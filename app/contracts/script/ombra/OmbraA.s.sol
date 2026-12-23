// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

// OMBRA phase A: everything that does not need the $OMBRA token, deployed, configured and handed to OmbraGuard (the
// 48-hour timelock) in one run. Same feature set and the same settings as the reference deployment; every owner is ours.
//
//   OmbraPool, OmbraLens, InviteBond, TreasurySponsor, StockVault3 (35 stock tokens + Chainlink feeds), stock funder,
//   ComputeDesk (RTX 4090 / A100 / H100, three series each), TimelockController (48 h) + OmbraGuard, EthosLane,
//   AutoRepay, LineKey, AgentLease (pool custodian), IncomeRouter.
//
// env: PAYOUT (required, never the deployer: the only wallet capital and fees can ever go to)
//      KEEPER (default the OMBRA keeper), GUARDIAN / PROPOSER (default the broadcaster), INVITE_SIGNER (default the
//      broadcaster), ATTESTER (default KEEPER), PROVIDER_PAYOUT (default PAYOUT), DELAY (default 48 h),
//      OMBRA_A_OUT (default deployments/ombra-a-<chainId>.json)
//
// Dry run:   forge script script/ombra/OmbraA.s.sol:OmbraA --rpc-url <rpc> --sender <deployer>
// Broadcast: add --broadcast --slow --private-key <deployer key>

import {Script, console2} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";

import {OmbraChain} from "./OmbraChain.sol";
import {OmbraPool} from "../../src/OmbraPool.sol";
import {OmbraLens} from "../../src/OmbraLens.sol";
import {InviteBond} from "../../src/InviteBond.sol";
import {TreasurySponsor, IInviteBond, IScoreLens} from "../../src/TreasurySponsor.sol";
import {Params} from "../../src/OmbraTypes.sol";
import {StockVault3} from "../../src/v3/StockVault3.sol";
import {TokenStatus} from "../../src/v3/StockTypes.sol";
import {OmbraSeatFunder} from "../../src/buyback/OmbraSeatFunder.sol";
import {ComputeDesk} from "../../src/compute/ComputeDesk.sol";
import {OmbraGuard} from "../../src/gov/OmbraGuard.sol";
import {EthosLane} from "../../src/v2/gov/EthosLane.sol";
import {AutoRepay} from "../../src/v2/agent/AutoRepay.sol";
import {LineKey} from "../../src/v2/agent/LineKey.sol";
import {AgentLease} from "../../src/v2/agent/AgentLease.sol";
import {IncomeRouter} from "../../src/v2/agent/IncomeRouter.sol";
import {IOmbraAgentPool} from "../../src/v2/agent/interfaces/IOmbraAgentPool.sol";
import {IOmbraPool} from "../../src/interfaces/IOmbraPool.sol";
import {IIdentityRegistry} from "../../src/interfaces/IIdentityRegistry.sol";
import {IAggregatorV3} from "../../src/interfaces/IAggregatorV3.sol";

interface IOwnable2 {
    function owner() external view returns (address);
    function transferOwnership(address) external;
}

contract OmbraA is Script {
    using stdJson for string;

    /// @dev Most principal out against one stock token (as the reference deployment).
    uint64 internal constant STOCK_MAX_OUT = 500e6;
    uint256 internal constant REPAY_WINDOW = 6 hours;

    struct Roles {
        address me;
        address payout;
        address keeper;
        address guardian;
        address proposer;
        address inviteSigner;
        address attester;
        address providerPayout;
        uint256 delay;
    }

    struct Out {
        OmbraPool pool;
        OmbraLens lens;
        InviteBond bond;
        TreasurySponsor treasury;
        StockVault3 stock;
        OmbraSeatFunder stockFunder;
        ComputeDesk desk;
        TimelockController timelock;
        OmbraGuard guard;
        EthosLane lane;
        AutoRepay autoRepay;
        LineKey lineKey;
        AgentLease lease;
        IncomeRouter incomeRouter;
        uint256 block_;
    }

    function run() external returns (Out memory o) {
        require(block.chainid == OmbraChain.CHAIN_ID, "OmbraA: Robinhood Chain (or a fork of it) only");
        Roles memory r;
        r.delay = vm.envOr("DELAY", uint256(48 hours));
        o.block_ = block.number;

        vm.startBroadcast();
        (, r.me,) = vm.readCallers();
        r.payout = vm.envAddress("PAYOUT");
        r.keeper = vm.envOr("KEEPER", OmbraChain.KEEPER);
        r.guardian = vm.envOr("GUARDIAN", r.me);
        r.proposer = vm.envOr("PROPOSER", r.me);
        r.inviteSigner = vm.envOr("INVITE_SIGNER", r.me);
        r.attester = vm.envOr("ATTESTER", r.keeper);
        r.providerPayout = vm.envOr("PROVIDER_PAYOUT", r.payout);
        require(r.payout != address(0) && r.payout != r.me, "PAYOUT must be the owner's wallet, not the deployer key");
        require(r.delay >= 48 hours, "48-hour timelock");

        _core(o, r);
        _stock(o, r);
        _compute(o, r);
        o.timelock = _timelock(r);
        o.guard = new OmbraGuard(address(o.timelock), address(o.pool), address(o.desk), r.guardian);
        _lane(o, r);
        _agent(o, r);
        _handover(o);
        // the stock funder belongs to the guard from its first block (it only ever turns ETH into stake)
        o.stockFunder = new OmbraSeatFunder(_funderConfig(address(o.stock)), address(o.guard), r.keeper);
        vm.stopBroadcast();

        _check(o, r);
        _log(o);
        if (vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) _write(o, r);
    }

    // ------------------------------------------------------------------ pool, lens, bond, treasury

    function _core(Out memory o, Roles memory r) internal {
        IERC20 u = IERC20(OmbraChain.USDG);
        IIdentityRegistry reg = IIdentityRegistry(OmbraChain.REGISTRY);
        o.pool = new OmbraPool(u, reg, r.me);
        IOmbraPool p = IOmbraPool(address(o.pool));
        o.lens = new OmbraLens(p, reg);
        // a slashed bond goes to the owner's wallet
        o.bond = new InviteBond(p, u, reg, r.payout, r.me);
        o.treasury = new TreasurySponsor(
            p, u, reg, IInviteBond(address(o.bond)), IScoreLens(address(o.lens)), r.inviteSigner, r.me
        );
        o.treasury.registerIdentity();
        o.treasury.setPayout(r.payout);
    }

    // ------------------------------------------------------------------ stock vault (latest version)

    function _stock(Out memory o, Roles memory r) internal {
        string memory list = vm.readFile("deployments/stock-list-4663.json");
        address[] memory tokens = list.readAddressArray(".tokens");
        address[] memory feeds = list.readAddressArray(".feeds");
        uint256[] memory ltv = list.readUintArray(".ltvBps");
        require(tokens.length == feeds.length && tokens.length == ltv.length && tokens.length > 0, "bad stock list");

        // stock-line fees go to the owner's wallet, as in the reference deployment
        o.stock = new StockVault3(
            IOmbraPool(address(o.pool)), IERC20(OmbraChain.USDG), IIdentityRegistry(OmbraChain.REGISTRY), r.payout, r.me
        );
        o.stock.registerIdentity();
        o.stock.setPayout(r.payout);
        for (uint256 i; i < tokens.length; ++i) {
            o.stock.listToken(tokens[i], IAggregatorV3(feeds[i]), uint16(ltv[i]), TokenStatus.Open, STOCK_MAX_OUT);
        }
    }

    function _funderConfig(address vault) internal pure returns (OmbraSeatFunder.Config memory) {
        return OmbraSeatFunder.Config({
            usdg: OmbraChain.USDG,
            seatVault: vault,
            router: OmbraChain.ROUTER,
            poolFee: OmbraChain.USDG_POOL_FEE,
            tickSpacing: OmbraChain.USDG_POOL_SPACING,
            poolHooks: address(0),
            maxChunk: 0.02 ether,
            minInterval: 10 minutes
        });
    }

    // ------------------------------------------------------------------ compute desk (GPU hours)

    function _compute(Out memory o, Roles memory r) internal {
        o.desk = new ComputeDesk(IERC20(OmbraChain.USDG), r.me, r.keeper, r.keeper, r.providerPayout);
        o.desk.setPayout(r.payout);
        // the three GPUs, their first price (USD per hour, 6 decimals; the poster key moves them from here) and three
        // series each: 18 Jan, 19 Mar and 17 Jun 2027, 2% / 6% / 12% premium, 1,000 hours a series
        bytes32[3] memory keys = [bytes32("rtx4090"), bytes32("a100"), bytes32("h100")];
        string[3] memory names = ["RTX 4090", "A100 80GB", "H100"];
        string[3] memory symbols = ["RTX4090", "A100", "H100"];
        uint256[3] memory prices = [uint256(391_200), 1_021_400, 2_789_200];
        uint64[3] memory expiries = [uint64(1_800_230_400), 1_805_414_400, 1_813_190_400];
        uint16[3] memory premiums = [uint16(200), 600, 1200];
        for (uint256 g; g < 3; ++g) {
            uint256 id = o.desk.addGpu(keys[g], names[g], symbols[g]);
            o.desk.setPrice(id, prices[g]);
        }
        for (uint256 g; g < 3; ++g) {
            for (uint256 s; s < 3; ++s) {
                if (expiries[s] > block.timestamp) o.desk.openSeries(g, expiries[s], premiums[s], 1_000e18);
            }
        }
    }

    // ------------------------------------------------------------------ 48-hour timelock

    function _timelock(Roles memory r) internal returns (TimelockController) {
        address[] memory roles = new address[](1);
        roles[0] = r.proposer;
        // proposer, executor and canceller: one key for now (a Safe 2-of-3 can take over through the timelock itself)
        return new TimelockController(r.delay, roles, roles, address(0));
    }

    // ------------------------------------------------------------------ Ethos lane

    function _lane(Out memory o, Roles memory r) internal {
        o.lane = new EthosLane(
            IOmbraPool(address(o.pool)),
            IERC20(OmbraChain.USDG),
            IIdentityRegistry(OmbraChain.REGISTRY),
            r.attester,
            r.me,
            r.guardian
        );
        o.lane.registerIdentity();
        o.lane.setLaneParams(OmbraChain.laneParams());
        o.lane.setPayout(r.payout);
    }

    // ------------------------------------------------------------------ agent-side v2 contracts

    function _agent(Out memory o, Roles memory r) internal {
        IOmbraAgentPool p = IOmbraAgentPool(address(o.pool));
        o.autoRepay = new AutoRepay(p, r.guardian, REPAY_WINDOW);
        o.lineKey = new LineKey(p);
        o.lease = new AgentLease(p, r.guardian);
        o.incomeRouter = new IncomeRouter(p, r.guardian, REPAY_WINDOW);
        // a leased agent's NFT sits in AgentLease: the lease is a custodian, not its owner
        o.pool.setCustodian(address(o.lease), true);
    }

    // ------------------------------------------------------------------ everything to the guard

    function _owned(Out memory o) internal pure returns (address[6] memory) {
        return [address(o.pool), address(o.bond), address(o.treasury), address(o.stock), address(o.desk), address(o.lane)];
    }

    function _handover(Out memory o) internal {
        address[6] memory t = _owned(o);
        for (uint256 i; i < t.length; ++i) {
            IOwnable2(t[i]).transferOwnership(address(o.guard));
            o.guard.accept(t[i]);
        }
    }

    // ------------------------------------------------------------------ checks

    function _check(Out memory o, Roles memory r) internal view {
        address[6] memory t = _owned(o);
        for (uint256 i; i < t.length; ++i) require(IOwnable2(t[i]).owner() == address(o.guard), "handover");
        require(o.stockFunder.owner() == address(o.guard) && o.stockFunder.operator() == r.keeper, "stock funder");
        require(address(o.stockFunder.seatVault()) == address(o.stock), "stock funder vault");
        require(o.timelock.getMinDelay() == r.delay, "delay");
        require(o.timelock.hasRole(o.timelock.PROPOSER_ROLE(), r.proposer), "proposer");
        require(o.timelock.hasRole(o.timelock.EXECUTOR_ROLE(), r.proposer), "executor");
        require(!o.timelock.hasRole(o.timelock.DEFAULT_ADMIN_ROLE(), r.me), "no admin key");
        require(o.guard.timelock() == address(o.timelock) && o.guard.guardian() == r.guardian, "guard");
        require(o.treasury.payout() == r.payout && o.stock.payout() == r.payout && o.lane.payout() == r.payout, "payout");
        require(o.desk.payout() == r.payout, "desk payout");
        require(o.pool.isCustodian(address(o.lease)), "custodian");
        Params memory pp = o.pool.getParams();
        require(pp.minLoan == 5e6 && pp.maxLoan == 500e6 && pp.feeBps == 100 && pp.reserveFloor == 25e6, "pool params");
        IOmbraPool p = IOmbraPool(address(o.pool));
        require(p.sponsorInfo(o.stock.sponsorId()).hook == address(o.stock), "stock hook");
        require(p.sponsorInfo(o.lane.sponsorId()).hook == address(o.lane), "lane hook");
        require(!o.lane.isOpen(), "lane starts empty");
    }

    function _log(Out memory o) internal pure {
        console2.log("OmbraPool       ", address(o.pool));
        console2.log("OmbraLens       ", address(o.lens));
        console2.log("InviteBond      ", address(o.bond));
        console2.log("TreasurySponsor ", address(o.treasury));
        console2.log("StockVault3     ", address(o.stock));
        console2.log("stock funder    ", address(o.stockFunder));
        console2.log("ComputeDesk     ", address(o.desk));
        console2.log("Timelock (48 h) ", address(o.timelock));
        console2.log("OmbraGuard      ", address(o.guard));
        console2.log("EthosLane       ", address(o.lane));
        console2.log("AutoRepay       ", address(o.autoRepay));
        console2.log("LineKey         ", address(o.lineKey));
        console2.log("AgentLease      ", address(o.lease));
        console2.log("IncomeRouter    ", address(o.incomeRouter));
    }

    function _write(Out memory o, Roles memory r) internal {
        string memory j = "ombraA";
        j.serialize("chainId", block.chainid);
        j.serialize("l1Block", o.block_); // block.number on Robinhood Chain is the L1 block: L2 blocks come from the receipts
        j.serialize("deployer", r.me);
        j.serialize("payout", r.payout);
        j.serialize("keeper", r.keeper);
        j.serialize("guardian", r.guardian);
        j.serialize("proposer", r.proposer);
        j.serialize("inviteSigner", r.inviteSigner);
        j.serialize("attester", r.attester);
        j.serialize("providerPayout", r.providerPayout);
        j.serialize("delay", r.delay);
        j.serialize("pool", address(o.pool));
        j.serialize("lens", address(o.lens));
        j.serialize("inviteBond", address(o.bond));
        j.serialize("treasury", address(o.treasury));
        j.serialize("treasurySponsorId", o.treasury.sponsorId());
        j.serialize("stockVault3", address(o.stock));
        j.serialize("stockSponsorId", o.stock.sponsorId());
        j.serialize("stockFunder3", address(o.stockFunder));
        j.serialize("computeDesk", address(o.desk));
        j.serialize("hourTokenImpl", o.desk.hourTokenImpl());
        j.serialize("timelock", address(o.timelock));
        j.serialize("guard", address(o.guard));
        j.serialize("ethosLane", address(o.lane));
        j.serialize("ethosSponsorId", o.lane.sponsorId());
        j.serialize("autoRepay", address(o.autoRepay));
        j.serialize("lineKey", address(o.lineKey));
        j.serialize("agentLease", address(o.lease));
        string memory out = j.serialize("incomeRouter", address(o.incomeRouter));
        string memory file = vm.envOr("OMBRA_A_OUT", string.concat("deployments/ombra-a-", vm.toString(block.chainid), ".json"));
        vm.writeJson(out, file);
        console2.log("wrote", file);
    }
}
