// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title SolventGuardVault — the on-chain enforcement layer of Solvent Guard (Arbitrum port)
/// @notice Holds the agent's USDC float and exposes exactly one state-changing
/// method, `release`, callable only by the agent address. It enforces its own
/// hard per-transaction cap on-chain, so even a total compromise of the
/// off-chain policy engine (or the agent itself) cannot move more than the
/// cap in a single payment. This mirrors the NEAR vault
/// (contract/vault in the NEAR repo): policy (layer 1), key/wallet scope
/// (layer 2 — the agent wallet holds no USDC itself), vault cap (layer 3).
/// @dev Zero external dependencies. The token is any ERC-20 (the demo uses
/// MockUSDC, 6 decimals, open mint — the Arbitrum analogue of NEAR's
/// usdc.fakes.testnet). Amounts are raw token base units.
interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function decimals() external view returns (uint8);
}

contract SolventGuardVault {
    IERC20 public immutable token;
    address public owner;
    address public agent;
    uint256 public perTxCap; // base units, e.g. 1_000_000 = 1.00 USDC at 6 decimals

    event Released(address indexed agent, address indexed to, uint256 amount);
    event Funded(address indexed from, uint256 amount);
    event AgentSet(address indexed oldAgent, address indexed newAgent);
    event CapSet(uint256 oldCap, uint256 newCap);
    event OwnershipTransferred(address indexed oldOwner, address indexed newOwner);

    error OnlyOwner();
    error OnlyAgent();
    error AmountExceedsCap(uint256 amount, uint256 cap);
    error ZeroAmount();
    error ZeroAddress();
    error Reentrant();

    // Minimal reentrancy guard: release() makes an external token call,
    // and a hostile token (e.g. ERC-777 hooks) must not be able to
    // re-enter mid-transfer. Each call still enforces the per-tx cap.
    bool private _locked;

    modifier nonReentrant() {
        if (_locked) revert Reentrant();
        _locked = true;
        _;
        _locked = false;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert OnlyOwner();
        _;
    }

    modifier onlyAgent() {
        if (msg.sender != agent) revert OnlyAgent();
        _;
    }

    constructor(address token_, address agent_, uint256 perTxCap_) {
        if (token_ == address(0) || agent_ == address(0)) revert ZeroAddress();
        token = IERC20(token_);
        owner = msg.sender;
        agent = agent_;
        perTxCap = perTxCap_;
    }

    /// @notice Pay `amount` of the vault's token to `to`. Agent only, capped.
    function release(address to, uint256 amount) external onlyAgent nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (amount > perTxCap) revert AmountExceedsCap(amount, perTxCap);
        require(token.transfer(to, amount), "token transfer failed");
        emit Released(msg.sender, to, amount);
    }

    /// @notice Pull `amount` from the caller into the vault (caller must approve first).
    function fund(uint256 amount) external {
        require(token.transferFrom(msg.sender, address(this), amount), "token transfer failed");
        emit Funded(msg.sender, amount);
    }

    function setAgent(address newAgent) external onlyOwner {
        if (newAgent == address(0)) revert ZeroAddress();
        emit AgentSet(agent, newAgent);
        agent = newAgent;
    }

    function setCap(uint256 newCap) external onlyOwner {
        emit CapSet(perTxCap, newCap);
        perTxCap = newCap;
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function balance() external view returns (uint256) {
        return token.balanceOf(address(this));
    }
}
