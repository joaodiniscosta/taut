// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.28;

/// @title A lock against real money
/// @notice These contracts have had no independent audit, so they refuse to be
/// deployed on any network that is not a known test network.
abstract contract TestNetworksOnly {
    error NotATestNetwork(uint256 chainId);

    constructor() {
        uint256 id = block.chainid;
        // Sepolia, Base Sepolia, OP Sepolia, Arbitrum Sepolia, a local node, and the chain inside the page.
        if (id != 11155111 && id != 84532 && id != 11155420 && id != 421614 && id != 31337 && id != 7710) revert NotATestNetwork(id);
    }
}
