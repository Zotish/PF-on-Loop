// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract TokenTimelock {
    address public immutable beneficiary;
    uint256 public immutable releaseTime;

    constructor(address beneficiary_, uint256 releaseTime_) {
        require(beneficiary_ != address(0), "BAD_BENEFICIARY");
        require(releaseTime_ > block.timestamp, "BAD_RELEASE_TIME");
        beneficiary = beneficiary_;
        releaseTime = releaseTime_;
    }

    function release(address token) external {
        require(block.timestamp >= releaseTime, "NOT_RELEASE_TIME");
        uint256 amount = IERC20(token).balanceOf(address(this));
        require(amount > 0, "NO_TOKENS");
        IERC20(token).transfer(beneficiary, amount);
    }
}
