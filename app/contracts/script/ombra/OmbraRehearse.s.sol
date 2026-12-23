// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

// User flows against a phase A + phase B deployment on an anvil FORK of Robinhood Chain (never mainnet): anvil runs with
// --auto-impersonate and this script is broadcast with --unlocked, so it can move USDG and stock tokens from holders
// that exist on chain, and act as the current creator-fee recipient of the stand-in token.
//
//   1. lend 50 USDG; a backer stakes 20 USDG; an ERC-8004 agent gets a 5 USDG line, borrows 5 USDG and repays
//   2. stock line: the stock vault is funded, an agent locks NVDA, borrows 5 USDG on it, repays, closes, gets NVDA back
//   3. Compute: buy 2 RTX 4090 hours
//   4. fee engine: 4 USDG through RevenueRouter, then BuyAndBack buys the token with 1 USDG and burns it
//   5. creator fee: the splitter takes the creator role, a trade makes fees, claimAndSplit pays the seat funder its
//      share, the keeper swaps it into the seat vault, the team pays the daily split (stock funder, GPU wallet, burn)
//   6. the keeper posts the seat market price
//
// FORK ONLY: OMBRA_A_FILE=deployments/fork/ombra-a-4663.json OMBRA_B_FILE=deployments/fork/ombra-b-4663.json \
//   forge script script/ombra/OmbraRehearse.s.sol:OmbraRehearse --rpc-url http://127.0.0.1:8547 --unlocked \
//   --sender 0xfC447d76eFB523fc6e77F83Efa6C07a453cA4B4a --broadcast --slow

import {Script, console2} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {OmbraChain} from "./OmbraChain.sol";
import {OmbraPool} from "../../src/OmbraPool.sol";
import {Consent, Loan} from "../../src/OmbraTypes.sol";
import {StockVault3} from "../../src/v3/StockVault3.sol";
import {ComputeDesk} from "../../src/compute/ComputeDesk.sol";
import {RevenueRouter} from "../../src/v2/gov/RevenueRouter.sol";
import {BuyAndBack} from "../../src/v2/gov/BuyAndBack.sol";
import {OmbraFeeSplitter, ILaunchFactory, IPoolHook} from "../../src/buyback/OmbraFeeSplitter.sol";
import {OmbraSeatFunder, V4PoolKey, IUniversalRouter} from "../../src/buyback/OmbraSeatFunder.sol";
import {OmbraDailySplit} from "../../src/buyback/OmbraDailySplit.sol";
import {SeatMarket} from "../../src/v3/SeatMarket.sol";
import {IIdentityRegistry} from "../../src/interfaces/IIdentityRegistry.sol";

interface IHookOps {
    function feeSweepOperator() external view returns (address);
    function sweepPoolFees(bytes32 poolId, uint256 minBuybackTokensOut) external;
}

interface IPermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

interface IFactoryRead {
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

contract OmbraRehearse is Script {
    using stdJson for string;

    // anvil's public development keys: actors on the fork only
    uint256 constant K_OWNER = 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d;
    uint256 constant K_BACKER = 0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a;
    uint256 constant K_LENDER = 0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6;
    uint256 constant K_STOCK = 0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a;
    uint256 constant K_BUYER = 0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba;
    /// @dev Holds USDG and every stock token on Robinhood Chain (Uniswap v4 PoolManager); impersonated on the fork only.
    address constant HOLDER = OmbraChain.POOL_MANAGER;
    address constant NVDA = 0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC;

    IERC20 usdg = IERC20(OmbraChain.USDG);
    IIdentityRegistry reg = IIdentityRegistry(OmbraChain.REGISTRY);
    string a;
    string b;

    function run() external {
        require(block.chainid == OmbraChain.CHAIN_ID, "fork of Robinhood Chain only");
        require(vm.envOr("FORK", false), "set FORK=true: this script impersonates holders and must never run on mainnet");
        a = vm.readFile(vm.envString("OMBRA_A_FILE"));
        b = vm.readFile(vm.envString("OMBRA_B_FILE"));
        _fund();
        _creditLine();
        _stockLine();
        _compute();
        _feeEngine();
        _creatorFee();
        _seatPrice();
    }

    /// @notice Flows 5 and 6 only (after a run that stopped there).
    function rest() external {
        require(block.chainid == OmbraChain.CHAIN_ID && vm.envOr("FORK", false), "fork only");
        a = vm.readFile(vm.envString("OMBRA_A_FILE"));
        b = vm.readFile(vm.envString("OMBRA_B_FILE"));
        _creatorFee();
        _seatPrice();
    }

    /// @dev Impersonated contracts pay gas too: give them some ETH on the fork.
    function _gas(address who) internal {
        vm.rpc("anvil_setBalance", string.concat("[\"", vm.toString(who), "\", \"0xDE0B6B3A7640000\"]"));
        vm.deal(who, 1 ether);
    }

    function _addr(string memory j, string memory k) internal view returns (address) {
        return j.readAddress(string.concat(".", k));
    }

    function _fund() internal {
        _gas(HOLDER);
        vm.startBroadcast(HOLDER);
        usdg.transfer(vm.addr(K_LENDER), 100e6);
        usdg.transfer(vm.addr(K_BACKER), 50e6);
        usdg.transfer(vm.addr(K_OWNER), 10e6);
        usdg.transfer(vm.addr(K_STOCK), 40e6);
        usdg.transfer(vm.addr(K_BUYER), 50e6);
        IERC20(NVDA).transfer(vm.addr(K_STOCK), 1e18);
        vm.stopBroadcast();
        console2.log("[fund] USDG and 1 NVDA moved from a holder on the fork");
    }

    function _sign(uint256 pk, OmbraPool pool, Consent memory c) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, pool.hashConsent(c));
        return abi.encodePacked(r, s, v);
    }

    // 1 -------------------------------------------------------------- plain line: register, line, borrow 5, repay
    function _creditLine() internal {
        OmbraPool pool = OmbraPool(_addr(a, "pool"));
        address lender = vm.addr(K_LENDER);
        address owner = vm.addr(K_OWNER);
        address backer = vm.addr(K_BACKER);

        vm.startBroadcast(lender);
        usdg.approve(address(pool), 50e6);
        pool.deposit(50e6, lender, 0);
        vm.stopBroadcast();

        vm.startBroadcast(owner);
        uint256 agentId = reg.register();
        vm.stopBroadcast();

        vm.startBroadcast(backer);
        uint256 sponsorId = reg.register();
        usdg.approve(address(pool), 20e6);
        pool.enrollRoot(sponsorId, 20e6);
        vm.stopBroadcast();

        Consent memory c = Consent({
            agentId: agentId, sponsorId: sponsorId, owner: owner, maxPremiumBps: 0, nonce: 1, deadline: block.timestamp + 1 days
        });
        bytes memory sig = _sign(K_OWNER, pool, c);
        vm.startBroadcast(backer);
        pool.vouchWithConsent(sponsorId, agentId, 5e6, 0, c, sig);
        vm.stopBroadcast();

        vm.startBroadcast(owner);
        uint256 loanId = pool.borrow(agentId, 5e6, 1 days, owner, 1e6);
        Loan memory l = pool.loans(loanId);
        uint256 due = uint256(l.principal) + l.fee + l.premium;
        usdg.approve(address(pool), due);
        pool.repay(loanId, agentId, due);
        vm.stopBroadcast();
        require(pool.repaidCount() == 1 && pool.totalPrincipalOut() == 0, "repaid");
        console2.log("[line] agent", agentId);
        console2.log("[line] borrowed 5 USDG and repaid, loan", loanId, "due (USDG base units)", due);
    }

    // 2 -------------------------------------------------------------- stock line on NVDA
    function _stockLine() internal {
        OmbraPool pool = OmbraPool(_addr(a, "pool"));
        StockVault3 stock = StockVault3(_addr(a, "stockVault3"));
        address owner = vm.addr(K_STOCK);

        // the team funds the stock vault (its first stake enrolls it in the pool)
        vm.startBroadcast(vm.addr(K_BUYER));
        usdg.approve(address(stock), 20e6);
        stock.fund(20e6);
        vm.stopBroadcast();

        vm.startBroadcast(owner);
        uint256 agentId = reg.register();
        pool.setOperator(agentId, address(stock), true);
        vm.stopBroadcast();
        Consent memory c = Consent({
            agentId: agentId,
            sponsorId: stock.sponsorId(),
            owner: owner,
            maxPremiumBps: 0,
            nonce: 7,
            deadline: block.timestamp + 1 days
        });
        bytes memory sig = _sign(K_STOCK, pool, c);
        vm.startBroadcast(owner);
        IERC20(NVDA).approve(address(stock), 1e18);
        stock.deposit(agentId, NVDA, 1e18, c, sig);
        (uint256 avail,,) = stock.drawable(agentId);
        uint256 loanId = stock.draw(agentId, 5e6, 1 days, owner, 1e6);
        Loan memory l = pool.loans(loanId);
        uint256 due = uint256(l.principal) + l.fee + l.premium;
        usdg.approve(address(pool), due);
        pool.repay(loanId, agentId, due);
        stock.close(agentId);
        vm.stopBroadcast();
        require(IERC20(NVDA).balanceOf(owner) == 1e18, "NVDA back");
        console2.log("[stock] NVDA line, drawable (USDG base units)", avail);
        console2.log("[stock] borrowed 5 USDG, repaid, closed, 1 NVDA back; loan", loanId);
    }

    // 3 -------------------------------------------------------------- GPU hours
    function _compute() internal {
        ComputeDesk desk = ComputeDesk(_addr(a, "computeDesk"));
        address buyer = vm.addr(K_BUYER);
        (uint256 cost,) = desk.quote(0, 2e18);
        vm.startBroadcast(buyer);
        usdg.approve(address(desk), cost);
        desk.buy(0, 2e18, cost, buyer, -1);
        vm.stopBroadcast();
        ComputeDesk.SeriesInfo memory s = desk.seriesInfo(0);
        require(IERC20(s.token).balanceOf(buyer) == 2e18, "hours");
        console2.log("[compute] 2 RTX 4090 hours bought, cost (USDG base units)", cost);
    }

    // 4 -------------------------------------------------------------- fee engine: split, buy, burn
    function _feeEngine() internal {
        RevenueRouter router = RevenueRouter(_addr(b, "revenueRouter"));
        BuyAndBack buyer = BuyAndBack(_addr(b, "buyAndBack"));
        IERC20 token = IERC20(_addr(b, "token"));
        uint256 burnedBefore = token.balanceOf(OmbraChain.BURN);
        vm.startBroadcast(vm.addr(K_BUYER));
        usdg.transfer(address(router), 4e6);
        router.distribute();
        // BuyAndBack now holds 30% (1.2 USDG); a day spends at most a seventh, never less than 1 USDG
        buyer.buy(1e6, 0);
        vm.stopBroadcast();
        uint256 burned = token.balanceOf(OmbraChain.BURN) - burnedBefore;
        require(burned > 0, "burned");
        console2.log("[engine] 4 USDG split 50/30/20; 1 USDG bought and burned tokens (wei)", burned);
    }

    // 5 -------------------------------------------------------------- creator fee: splitter, seat funder, daily split
    function _creatorFee() internal {
        OmbraFeeSplitter sp = OmbraFeeSplitter(payable(_addr(b, "feeSplitter")));
        OmbraSeatFunder sf = OmbraSeatFunder(payable(_addr(b, "seatFunder")));
        address token = _addr(b, "token");
        bytes32 poolId = b.readBytes32(".tokenPoolId");
        address team = _addr(b, "team");
        address keeper = _addr(a, "keeper");

        // the creator fee recipient hands the role to the splitter (on mainnet: the wallet that created $OMBRA)
        address current = IFactoryRead(OmbraChain.PONS_FACTORY).getLaunchedToken(token).creatorFeeRecipient;
        _gas(current);
        _gas(IHookOps(OmbraChain.PONS_HOOK).feeSweepOperator());
        vm.startBroadcast(current);
        ILaunchFactory(OmbraChain.PONS_FACTORY).transferCreatorFeeRecipient(token, address(sp));
        vm.stopBroadcast();
        require(IPoolHook(OmbraChain.PONS_HOOK).launches(poolId).creator == address(sp), "role");

        vm.startBroadcast(vm.addr(K_BUYER));
        sp.activate();
        _roundTrip(token, 1 ether);
        vm.stopBroadcast();
        // the launchpad's sweep (its own operator, any time) moves the pool's fees into the escrow
        vm.startBroadcast(IHookOps(OmbraChain.PONS_HOOK).feeSweepOperator());
        IHookOps(OmbraChain.PONS_HOOK).sweepPoolFees(poolId, 0);
        vm.stopBroadcast();

        uint256 teamBefore = team.balance;
        vm.startBroadcast(vm.addr(K_BUYER));
        (uint256 toStaking, uint256 toTeam) = sp.claimAndSplit();
        vm.stopBroadcast();
        require(toStaking > 0 && team.balance - teamBefore == toTeam, "split");
        console2.log("[split] to seat funder (wei)", toStaking);
        console2.log("[split] to team (wei)       ", toTeam);
        console2.log("[split] share now (bps)     ", sp.shareBps());

        // the keeper turns the seat funder's ETH into USDG behind the seat vault (no floor on a fork: price moves here)
        uint256 chunk = address(sf).balance < 0.02 ether ? address(sf).balance : 0.02 ether;
        vm.startBroadcast(keeper);
        uint256 got = sf.fund(chunk, 1);
        vm.stopBroadcast();
        console2.log("[split] seat funder swapped ETH into the seat vault, USDG", got);

        _daily();
    }

    function _daily() internal {
        OmbraDailySplit daily = OmbraDailySplit(_addr(b, "dailySplit"));
        address team = _addr(b, "team");
        address stockFunder = _addr(a, "stockFunder3");
        address gpu = _addr(b, "gpuWallet");
        // the team's daily send: 30% of what was split, a third each to stock funder, GPU wallet, buy-and-burn
        uint256 owed = daily.owed();
        uint256 sfBefore = stockFunder.balance;
        uint256 gpuBefore = gpu.balance;
        vm.startBroadcast(team);
        uint256 burned = daily.share{value: owed}(0);
        vm.stopBroadcast();
        require(daily.owed() == 0 && burned > 0, "daily");
        console2.log("[daily] owed and paid (wei)", owed);
        console2.log("[daily] to stock funder    ", stockFunder.balance - sfBefore);
        console2.log("[daily] to GPU wallet      ", gpu.balance - gpuBefore);
        console2.log("[daily] tokens burned      ", burned);
    }

    function _swap(address token, bool buy, uint256 amountIn) internal {
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(
            V4PoolKey(address(0), token, 0, 200, OmbraChain.PONS_HOOK), buy, uint128(amountIn), uint128(0), uint256(0), bytes("")
        );
        if (buy) {
            params[1] = abi.encode(address(0), amountIn);
            params[2] = abi.encode(token, uint256(0));
        } else {
            params[1] = abi.encode(token, amountIn);
            params[2] = abi.encode(address(0), uint256(0));
        }
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(hex"060c0f", params);
        IUniversalRouter(OmbraChain.ROUTER).execute{value: buy ? amountIn : 0}(hex"10", inputs, block.timestamp + 600);
    }

    function _roundTrip(address token, uint256 eth) internal {
        address me = vm.addr(K_BUYER);
        uint256 t0 = IERC20(token).balanceOf(me);
        _swap(token, true, eth);
        uint256 got = IERC20(token).balanceOf(me) - t0;
        IERC20(token).approve(OmbraChain.PERMIT2, type(uint256).max);
        IPermit2(OmbraChain.PERMIT2).approve(token, OmbraChain.ROUTER, type(uint160).max, uint48(block.timestamp + 1 days));
        _swap(token, false, got);
    }

    // 6 -------------------------------------------------------------- the seat vault's price source
    function _seatPrice() internal {
        SeatMarket m = SeatMarket(_addr(b, "seatMarket"));
        uint256 spot = m.spotPrice();
        vm.startBroadcast(_addr(a, "keeper"));
        m.post(spot);
        vm.stopBroadcast();
        (uint256 posted,) = m.postedPrice();
        require(posted == spot && spot != 0, "posted");
        console2.log("[seat] keeper posted the token price (USDG per token, scaled)", spot);
    }
}
