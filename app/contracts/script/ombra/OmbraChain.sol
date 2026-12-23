// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {EthosLane} from "../../src/v2/gov/EthosLane.sol";
import {BuyAndBack} from "../../src/v2/gov/BuyAndBack.sol";

/// @notice Everything the OMBRA deployment takes from Robinhood Chain as it is (none of it is ours, none of it is the
///         earlier project's): USDG, the ERC-8004 registries, Chainlink, Uniswap v4 and the Pons v3 launchpad.
library OmbraChain {
    uint256 internal constant CHAIN_ID = 4663;

    address internal constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address internal constant REGISTRY = 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432;
    address internal constant REPUTATION = 0x8004BAa17C55a88189AE136b182e5fdA19dE9b63;
    address internal constant MULTICALL = 0xcA11bde05977b3631167028862bE2a173976CA11;
    /// @dev Chainlink ETH / USD: 8 decimals, written on a 0.5% move or once a day.
    address internal constant ETH_USD = 0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9;

    // Uniswap v4 on Robinhood Chain
    address internal constant POOL_MANAGER = 0x8366a39CC670B4001A1121B8F6A443A643e40951;
    address internal constant ROUTER = 0x8876789976dEcBfCbBbe364623C63652db8C0904; // Universal Router
    address internal constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    /// @dev The ETH / USDG v4 pool every funder swaps through: fee 0.01%, tick spacing 1, no hook.
    uint24 internal constant USDG_POOL_FEE = 100;
    int24 internal constant USDG_POOL_SPACING = 1;

    // Pons v3 (launchTokenInstant: a v4 pool from block one, ETH as currency0)
    address internal constant PONS_FACTORY = 0x134216dE473810945cD63d6c874e7a5c42E64ced;
    address internal constant PONS_ESCROW = 0xBb7CfC31ce0f041D8C63C6A21d8C1076e29EE95C;
    address internal constant PONS_HOOK = 0xB496109611aAFb4F4B3792fff19F7bc80e5D65Cc;

    address internal constant BURN = 0x000000000000000000000000000000000000dEaD;

    // OMBRA's own hot keys (Keychain account "ombra"); the keys themselves never appear in the repo
    address internal constant DEPLOYER = 0xfC447d76eFB523fc6e77F83Efa6C07a453cA4B4a;
    address internal constant KEEPER = 0x1FBBfE1fE83D034D30d3Ddf7ea647671eFF65251;
    address internal constant BRIDGE_OPERATOR = 0x349bD2b47C4B5Cf60c1810933687000e2F313b85;

    function usdgPoolId() internal pure returns (bytes32) {
        return keccak256(abi.encode(address(0), USDG, USDG_POOL_FEE, USDG_POOL_SPACING, address(0)));
    }

    function tokenPoolId(address token, uint24 fee, int24 spacing) internal pure returns (bytes32) {
        return keccak256(abi.encode(address(0), token, fee, spacing, PONS_HOOK));
    }

    /// @dev The Ethos lane's limits, the same as the reference deployment: small on purpose.
    function laneParams() internal pure returns (EthosLane.LaneParams memory) {
        return EthosLane.LaneParams({
            lineAmount: 10e6,
            maxOutstanding: 100e6,
            breakerLoss: 20e6,
            attestationTtl: 15 minutes,
            epochLength: 1 days,
            maxLoanTerm: 14 days,
            idlePeriod: 14 days,
            breakerWindow: 30 days,
            minScore: 1400,
            maxLinesPerEpoch: 2
        });
    }

    /// @dev BuyAndBack's limits: at most 25 USDG a buy, an hour apart, 5% under the oracle, a seventh of the balance a day.
    function buyParams() internal pure returns (BuyAndBack.BuyParams memory) {
        return BuyAndBack.BuyParams({chunkMax: 25e6, gap: 1 hours, maxPriceAge: 1 hours, maxSlippageBps: 500, budgetDivisor: 7});
    }
}
