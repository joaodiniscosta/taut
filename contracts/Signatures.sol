// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity ^0.8.28;

/// @title Who signed this
library Signatures {
    /// Only plain signatures of 65 bytes, and only the one of the two valid forms
    /// that everybody agrees on. Zero means that nobody did.
    function signerOf(bytes32 digest, bytes memory signature) internal pure returns (address) {
        if (signature.length != 65) return address(0);
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := mload(add(signature, 32))
            s := mload(add(signature, 64))
            v := byte(0, mload(add(signature, 96)))
        }
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) return address(0);
        return ecrecover(digest, v, r, s);
    }
}
