// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

// OMBRA phase B: run right after $OMBRA exists on Pons (v3, its own v4 pool). Everything that needs the token, wired to
// the phase A contracts and handed to OmbraGuard (the 48-hour timelock) in the same run:
//
//   OmbraPoolPrice (the pool's 30-minute mean), SeatMarket (the seat vault's price source) + SeatSeller, SeatVault2,
//   seat funder, OmbraFeeSplitter (10% of the creator fee to the seat funder, 20% for good from a 20.58 ETH market
//   cap, the rest to the team), OmbraDailySplit + OmbraDailyFeeder (the team's three fixed 10% parts: stock funder,
//   buy-and-burn, GPU wallet), OmbraBuyPrice + OmbraBuyRouter + BuyAndBack + RevenueRouter (the fee engine).
//
// Nothing changes on the launchpad until the creator fee recipient (the wallet that created the token) calls
//   factory.transferCreatorFeeRecipient(token, feeSplitter); then anyone calls feeSplitter.activate().
//
// env: TOKEN (required), TEAM (required: the team's wallet, it receives the team share and owns the daily feeder),
//      GPU_WALLET (default phase A's PAYOUT), OMBRA_A_FILE (default deployments/ombra-a-<chainId>.json),
//      OMBRA_B_OUT (default deployments/ombra-b-<chainId>.json)
//
// Dry run:   TOKEN=0x… TEAM=0x… forge script script/ombra/OmbraB.s.sol:OmbraB --rpc-url <rpc> --sender <deployer>
// Broadcast: add --broadcast --slow --private-key <deployer key>

import {Script, console2} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";

import {OmbraChain} from "./OmbraChain.sol";
import {SeatMarket} from "../../src/v3/SeatMarket.sol";
import {SeatSeller} from "../../src/v3/SeatSeller.sol";
import {SeatVault2} from "../../src/v3/SeatVault2.sol";
import {OmbraGuard} from "../../src/gov/OmbraGuard.sol";
import {OmbraPoolPrice} from "../../src/buyback/OmbraPoolPrice.sol";
import {OmbraSeatFunder} from "../../src/buyback/OmbraSeatFunder.sol";
import {OmbraFeeSplitter, IPoolHook, HookLaunch} from "../../src/buyback/OmbraFeeSplitter.sol";
import {OmbraDailySplit} from "../../src/buyback/OmbraDailySplit.sol";
import {OmbraDailyFeeder} from "../../src/buyback/OmbraDailyFeeder.sol";
import {OmbraBuyPrice, IPoolReference} from "../../src/revenue/OmbraBuyPrice.sol";
import {OmbraBuyRouter} from "../../src/revenue/OmbraBuyRouter.sol";
import {BuyAndBack} from "../../src/v2/gov/BuyAndBack.sol";
import {RevenueRouter} from "../../src/v2/gov/RevenueRouter.sol";
import {IReserveFunder} from "../../src/v2/gov/interfaces/IGovDeps.sol";
import {ISeatMarket} from "../../src/interfaces/ISeatMarket.sol";
import {ISeatSeller} from "../../src/interfaces/ISeatSeller.sol";
import {IOmbraPool} from "../../src/interfaces/IOmbraPool.sol";
import {IIdentityRegistry} from "../../src/interfaces/IIdentityRegistry.sol";
import {IAggregatorV3} from "../../src/interfaces/IAggregatorV3.sol";

/// @notice Pons v3's launch record (read-only).
interface IPonsFactory {
    struct Launched {
        address token;
        address curve;
        address deployer;
        address creatorFeeRecipient;
        address pairToken;
        uint256 graduationThreshold;
        uint24 poolFee;
        int24 tickSpacing;
        uint16 creatorTaxBps;
        bool buybackEnabled;
        uint8 phase;
        uint256 sweptQuote;
        uint256 sweptTokens;
        uint256 sweptAt;
        bool exists;
    }

    function getLaunchedToken(address token) external view returns (Launched memory);
}

contract OmbraB is Script {
    using stdJson for string;

    /// @dev The launchpad's graduation market cap: (1.68 + 4.2)^2 / 1.68 ETH. Same milestone as the reference.
    uint256 internal constant MILESTONE_ETH = 20.58 ether;
    uint256 internal constant BASE_BPS = 1000;
    uint256 internal constant BOOSTED_BPS = 2000;

    struct A {
        address me;
        address pool;
        address treasury;
        address stockFunder;
        address payable guard;
        address keeper;
        address payout;
        address guardian;
        address team;
        address gpuWallet;
        address token;
        uint24 fee;
        int24 spacing;
        bytes32 poolId;
    }

    struct Out {
        OmbraPoolPrice poolPrice;
        SeatMarket market;
        SeatSeller seller;
        SeatVault2 seat;
        OmbraSeatFunder seatFunder;
        OmbraFeeSplitter splitter;
        OmbraDailySplit daily;
        OmbraDailyFeeder feeder;
        OmbraBuyPrice buyPrice;
        OmbraBuyRouter buyRouter;
        BuyAndBack buyer;
        RevenueRouter router;
        uint256 block_;
    }

    function run() external returns (Out memory o) {
        require(block.chainid == OmbraChain.CHAIN_ID, "OmbraB: Robinhood Chain (or a fork of it) only");
        A memory a = _readA();
        a.token = vm.envAddress("TOKEN");
        a.team = vm.envAddress("TEAM");
        a.gpuWallet = vm.envOr("GPU_WALLET", a.payout);
        _launch(a);
        o.block_ = block.number;

        vm.startBroadcast();
        (, a.me,) = vm.readCallers();
        require(a.team != a.me && a.gpuWallet != a.me, "TEAM and GPU_WALLET are owner wallets, not the deployer key");
        o.poolPrice = new OmbraPoolPrice(OmbraChain.PONS_HOOK, OmbraChain.POOL_MANAGER, a.poolId, 1800);
        _seat(o, a);
        _split(o, a);
        _engine(o, a);
        vm.stopBroadcast();

        _check(o, a);
        _log(o);
        if (vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) _write(o, a);
    }

    function _readA() internal view returns (A memory a) {
        string memory f = vm.envOr("OMBRA_A_FILE", string.concat("deployments/ombra-a-", vm.toString(block.chainid), ".json"));
        string memory j = vm.readFile(f);
        a.pool = j.readAddress(".pool");
        a.treasury = j.readAddress(".treasury");
        a.stockFunder = j.readAddress(".stockFunder3");
        a.guard = payable(j.readAddress(".guard"));
        a.keeper = j.readAddress(".keeper");
        a.payout = j.readAddress(".payout");
        require(a.pool.code.length != 0 && a.guard.code.length != 0, "phase A is not on this chain");
        a.guardian = OmbraGuard(a.guard).guardian();
    }

    /// @dev The token must be a Pons v3 launch: ETH / token v4 pool behind the Pons hook, 18 decimals.
    function _launch(A memory a) internal view {
        IPonsFactory.Launched memory l = IPonsFactory(OmbraChain.PONS_FACTORY).getLaunchedToken(a.token);
        require(l.exists && l.token == a.token, "TOKEN is not a Pons v3 launch");
        a.fee = l.poolFee;
        a.spacing = l.tickSpacing;
        a.poolId = OmbraChain.tokenPoolId(a.token, a.fee, a.spacing);
        HookLaunch memory h = IPoolHook(OmbraChain.PONS_HOOK).launches(a.poolId);
        require(h.registered && h.memecoin == a.token && !h.memecoinIsCurrency0, "pool not found behind the Pons hook");
        require(IERC20Metadata(a.token).decimals() == 18, "token decimals");
        console2.log("creator fee recipient now", l.creatorFeeRecipient);
        console2.log("creator tax (bps)        ", l.creatorTaxBps);
        console2.logBytes32(a.poolId);
    }

    // ------------------------------------------------------------------ seat vault (latest version) + price source

    function _seat(Out memory o, A memory a) internal {
        o.market = new SeatMarket(a.token, 18, OmbraChain.POOL_MANAGER, a.poolId, OmbraChain.usdgPoolId(), a.guard, a.keeper);
        o.seller = new SeatSeller(
            SeatSeller.Config({
                token: a.token,
                usdg: OmbraChain.USDG,
                router: OmbraChain.ROUTER,
                permit2: OmbraChain.PERMIT2,
                tokenPoolFee: a.fee,
                tokenPoolSpacing: a.spacing,
                tokenPoolHooks: OmbraChain.PONS_HOOK,
                usdgPoolFee: OmbraChain.USDG_POOL_FEE,
                usdgPoolSpacing: OmbraChain.USDG_POOL_SPACING
            })
        );
        o.seat = new SeatVault2(
            IOmbraPool(a.pool),
            IERC20(OmbraChain.USDG),
            IIdentityRegistry(OmbraChain.REGISTRY),
            IERC20(a.token),
            ISeatMarket(address(o.market)),
            a.keeper,
            a.me
        );
        o.seat.registerIdentity();
        o.seat.setPayout(a.payout);
        o.seat.setSeller(ISeatSeller(address(o.seller)));
        o.seat.transferOwnership(a.guard);
        OmbraGuard(a.guard).accept(address(o.seat));
        o.seatFunder = new OmbraSeatFunder(
            OmbraSeatFunder.Config({
                usdg: OmbraChain.USDG,
                seatVault: address(o.seat),
                router: OmbraChain.ROUTER,
                poolFee: OmbraChain.USDG_POOL_FEE,
                tickSpacing: OmbraChain.USDG_POOL_SPACING,
                poolHooks: address(0),
                maxChunk: 0.02 ether,
                minInterval: 10 minutes
            }),
            a.guard,
            a.keeper
        );
    }

    // ------------------------------------------------------------------ creator fee: splitter + daily split

    function _split(Out memory o, A memory a) internal {
        o.splitter = new OmbraFeeSplitter(
            OmbraFeeSplitter.Config({
                token: a.token,
                factory: OmbraChain.PONS_FACTORY,
                escrow: OmbraChain.PONS_ESCROW,
                hook: OmbraChain.PONS_HOOK,
                poolId: a.poolId,
                staking: address(o.seatFunder),
                team: a.team,
                priceRef: address(o.poolPrice),
                milestoneEth: MILESTONE_ETH,
                baseBps: BASE_BPS,
                boostedBps: BOOSTED_BPS
            }),
            a.guard
        );
        o.daily = new OmbraDailySplit(
            OmbraDailySplit.Config({
                token: a.token,
                router: OmbraChain.ROUTER,
                splitter: address(o.splitter),
                priceRef: address(o.poolPrice),
                stockFunder: payable(a.stockFunder),
                gpuWallet: payable(a.gpuWallet),
                startTotal: 0,
                poolFee: a.fee,
                tickSpacing: a.spacing,
                poolHooks: OmbraChain.PONS_HOOK
            })
        );
        o.feeder = new OmbraDailyFeeder(address(o.daily), payable(a.team), a.keeper);
    }

    // ------------------------------------------------------------------ fee engine

    function _engine(Out memory o, A memory a) internal {
        o.buyPrice =
            new OmbraBuyPrice(a.token, IPoolReference(address(o.poolPrice)), IAggregatorV3(OmbraChain.ETH_USD), 26 hours);
        o.buyRouter = new OmbraBuyRouter(
            OmbraBuyRouter.Config({
                token: a.token,
                usdg: OmbraChain.USDG,
                router: OmbraChain.ROUTER,
                permit2: OmbraChain.PERMIT2,
                tokenPoolFee: a.fee,
                tokenPoolSpacing: a.spacing,
                tokenPoolHooks: OmbraChain.PONS_HOOK,
                usdgPoolFee: OmbraChain.USDG_POOL_FEE,
                usdgPoolSpacing: OmbraChain.USDG_POOL_SPACING
            })
        );
        // no recipient: every token bought goes to the burn address, and no owner can change that
        o.buyer = new BuyAndBack(
            IERC20(OmbraChain.USDG), IERC20(a.token), o.buyRouter, o.buyPrice, address(0), a.me, a.guardian
        );
        o.buyer.setBuyParams(OmbraChain.buyParams());
        o.buyer.transferOwnership(a.guard);
        OmbraGuard(a.guard).accept(address(o.buyer));
        o.router = new RevenueRouter(
            IERC20(OmbraChain.USDG), IReserveFunder(a.pool), a.treasury, address(o.buyer), a.guard, a.guardian
        );
    }

    // ------------------------------------------------------------------ checks

    function _check(Out memory o, A memory a) internal view {
        IOmbraPool pool = IOmbraPool(a.pool);
        require(o.poolPrice.poolId() == a.poolId, "pool id");
        require(o.market.owner() == a.guard && o.market.keeper() == a.keeper, "market");
        require(o.market.spotPrice() != 0, "market spot");
        require(o.seat.owner() == a.guard && o.seat.payout() == a.payout, "seat handover");
        require(o.seat.operator() == a.keeper && address(o.seat.seller()) == address(o.seller), "seat config");
        require(pool.sponsorInfo(o.seat.sponsorId()).hook == address(o.seat), "seat hook");
        require(o.seatFunder.owner() == a.guard && address(o.seatFunder.seatVault()) == address(o.seat), "seat funder");
        require(o.splitter.owner() == a.guard && o.splitter.staking() == address(o.seatFunder), "splitter");
        require(
            o.splitter.team() == a.team && o.splitter.baseBps() == BASE_BPS && o.splitter.boostedBps() == BOOSTED_BPS,
            "split"
        );
        require(o.daily.stockFunder() == a.stockFunder && o.daily.gpuWallet() == a.gpuWallet, "daily split");
        require(address(o.daily.splitter()) == address(o.splitter) && o.daily.startTotal() == 0, "daily start");
        require(address(o.feeder.daily()) == address(o.daily) && o.feeder.team() == a.team, "feeder");
        require(o.buyer.owner() == a.guard && o.router.owner() == a.guard, "engine owner");
        require(o.buyer.recipient() == OmbraChain.BURN && address(o.buyer.token()) == a.token, "buyer");
        require(o.router.treasury() == a.treasury && o.router.buyAndBack() == address(o.buyer), "router legs");
        (, uint8 source) = o.poolPrice.referencePrice();
        if (source == 0) console2.log("note: no reference price this block (a swap in the same second)");
    }

    function _log(Out memory o) internal pure {
        console2.log("OmbraPoolPrice   ", address(o.poolPrice));
        console2.log("SeatMarket       ", address(o.market));
        console2.log("SeatSeller       ", address(o.seller));
        console2.log("SeatVault2       ", address(o.seat));
        console2.log("seat funder      ", address(o.seatFunder));
        console2.log("OmbraFeeSplitter ", address(o.splitter));
        console2.log("OmbraDailySplit  ", address(o.daily));
        console2.log("OmbraDailyFeeder ", address(o.feeder));
        console2.log("OmbraBuyPrice    ", address(o.buyPrice));
        console2.log("OmbraBuyRouter   ", address(o.buyRouter));
        console2.log("BuyAndBack       ", address(o.buyer));
        console2.log("RevenueRouter    ", address(o.router));
    }

    function _write(Out memory o, A memory a) internal {
        string memory j = "ombraB";
        j.serialize("chainId", block.chainid);
        j.serialize("l1Block", o.block_); // block.number on Robinhood Chain is the L1 block: L2 blocks come from the receipts
        j.serialize("token", a.token);
        j.serialize("tokenPoolId", a.poolId);
        j.serialize("team", a.team);
        j.serialize("gpuWallet", a.gpuWallet);
        j.serialize("poolPrice", address(o.poolPrice));
        j.serialize("seatMarket", address(o.market));
        j.serialize("seatSeller", address(o.seller));
        j.serialize("seatVault2", address(o.seat));
        j.serialize("seatSponsorId", o.seat.sponsorId());
        j.serialize("seatFunder", address(o.seatFunder));
        j.serialize("feeSplitter", address(o.splitter));
        j.serialize("dailySplit", address(o.daily));
        j.serialize("dailyFeeder", address(o.feeder));
        j.serialize("buyPrice", address(o.buyPrice));
        j.serialize("buyRouter", address(o.buyRouter));
        j.serialize("buyAndBack", address(o.buyer));
        string memory out = j.serialize("revenueRouter", address(o.router));
        string memory file =
            vm.envOr("OMBRA_B_OUT", string.concat("deployments/ombra-b-", vm.toString(block.chainid), ".json"));
        vm.writeJson(out, file);
        console2.log("wrote", file);
    }
}
