// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Params, Loan, AgentRecord, SponsorView} from "../../../OmbraTypes.sol";

/// @title The part of the deployed OmbraPool the agent-side v2 contracts use
/// @notice Every function here exists with this exact signature on OmbraPool
///         (the deployed pool on Robinhood Chain). Nothing in v2 needs the pool to change.
interface IOmbraAgentPool {
    /// @notice The pool asset (USDG, 6 decimals).
    function asset() external view returns (address);
    /// @notice The ERC-8004 identity registry the pool reads.
    function registry() external view returns (address);

    function borrow(uint256 agentId, uint256 amount, uint64 term, address to, uint256 maxFee)
        external
        returns (uint256 loanId);
    function repay(uint256 loanId, uint256 expectedAgentId, uint256 maxDue) external;
    function fundReserve(uint256 amount) external;

    function loans(uint256 loanId) external view returns (Loan memory);
    function loanCount() external view returns (uint256);
    function agentRecord(uint256 agentId) external view returns (AgentRecord memory);
    function getParams() external view returns (Params memory);
    function sponsorInfo(uint256 sponsorId) external view returns (SponsorView memory);
    function isBlocked(uint256 agentId) external view returns (bool);
    function ownerDefaults(address owner) external view returns (uint256);
    function isOperator(uint256 identityId, address owner_, address operator) external view returns (bool);
    function paused() external view returns (bool);
}

/// @title The part of the ERC-8004 identity registry the agent-side v2 contracts use
/// @notice Agents are ERC-721 tokens. The registry clears an agent's declared wallet when the token moves.
interface IOmbraAgentRegistry {
    function ownerOf(uint256 agentId) external view returns (address);
    function getAgentWallet(uint256 agentId) external view returns (address);
    function transferFrom(address from, address to, uint256 agentId) external;
}
