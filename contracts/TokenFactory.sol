// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "./PumpToken.sol";
import "./BondingCurve.sol";
import "./TokenTimelock.sol";

contract TokenFactory is Ownable {
    struct TokenInfo {
        address token;
        address curve;
        address creator;
        address timelock;
        uint256 createdAt;
    }

    address public feeRecipient;
    address public router;
    address public wbnb;
    uint256 public defaultFeeBps;
    uint256 public defaultBasePrice;
    uint256 public defaultSlope;
    uint256 public defaultMcapThreshold;
    uint256 public lockDuration;

    TokenInfo[] public tokens;

    event TokenCreated(address indexed token, address indexed curve, address indexed creator, address timelock);
    event DefaultsUpdated(
        uint256 feeBps,
        uint256 basePrice,
        uint256 slope,
        uint256 mcapThreshold,
        uint256 lockDuration,
        address feeRecipient,
        address router,
        address wbnb
    );

    constructor(
        address feeRecipient_,
        uint256 feeBps_,
        uint256 basePrice_,
        uint256 slope_,
        uint256 mcapThreshold_,
        address router_,
        address wbnb_,
        uint256 lockDuration_
    ) Ownable(msg.sender) {
        require(feeRecipient_ != address(0), "BAD_FEE_RECIPIENT");
        require(router_ != address(0), "BAD_ROUTER");
        require(wbnb_ != address(0), "BAD_WBNB");
        require(feeBps_ <= 1000, "FEE_TOO_HIGH");
        feeRecipient = feeRecipient_;
        defaultFeeBps = feeBps_;
        defaultBasePrice = basePrice_;
        defaultSlope = slope_;
        defaultMcapThreshold = mcapThreshold_;
        router = router_;
        wbnb = wbnb_;
        lockDuration = lockDuration_;
    }

    function createToken(string memory name_, string memory symbol_) external returns (address, address) {
        PumpToken token = new PumpToken(name_, symbol_);
        TokenTimelock timelock = new TokenTimelock(msg.sender, block.timestamp + lockDuration);
        BondingCurve curve = new BondingCurve(
            address(token),
            feeRecipient,
            defaultFeeBps,
            defaultBasePrice,
            defaultSlope,
            router,
            wbnb,
            defaultMcapThreshold,
            address(timelock),
            msg.sender
        );
        token.transfer(address(curve), token.totalSupply());
        tokens.push(TokenInfo(address(token), address(curve), msg.sender, address(timelock), block.timestamp));
        emit TokenCreated(address(token), address(curve), msg.sender, address(timelock));
        return (address(token), address(curve));
    }

    function totalTokens() external view returns (uint256) {
        return tokens.length;
    }

    function updateDefaults(
        uint256 feeBps_,
        uint256 basePrice_,
        uint256 slope_,
        uint256 mcapThreshold_,
        uint256 lockDuration_,
        address feeRecipient_,
        address router_,
        address wbnb_
    ) external onlyOwner {
        require(feeBps_ <= 1000, "FEE_TOO_HIGH");
        require(feeRecipient_ != address(0), "BAD_FEE_RECIPIENT");
        require(router_ != address(0), "BAD_ROUTER");
        require(wbnb_ != address(0), "BAD_WBNB");
        defaultFeeBps = feeBps_;
        defaultBasePrice = basePrice_;
        defaultSlope = slope_;
        defaultMcapThreshold = mcapThreshold_;
        lockDuration = lockDuration_;
        feeRecipient = feeRecipient_;
        router = router_;
        wbnb = wbnb_;
        emit DefaultsUpdated(
            feeBps_,
            basePrice_,
            slope_,
            mcapThreshold_,
            lockDuration_,
            feeRecipient_,
            router_,
            wbnb_
        );
    }
}
