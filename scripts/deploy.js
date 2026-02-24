const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log(`Deploying with: ${deployer.address}`);

  const feeRecipient = deployer.address;
  const feeBps = 500; // 5%
  const basePrice = ethers.parseEther("0.000001");
  const slope = ethers.parseEther("0.0000000002");
  const mcapThreshold = ethers.parseEther("100000"); // 100k tBNB market cap
  const router = "0x9Ac64Cc6e4415144C455BD8E4837Fea55603e5c3";
  const wbnb = "0xae13d989dac2f0debF410408851eb2f43d0b7c8d".toLowerCase();
  const lockDuration = 365 * 24 * 60 * 60; // 1 year

  const Factory = await ethers.getContractFactory("TokenFactory");
  const factory = await Factory.deploy(
    feeRecipient,
    feeBps,
    basePrice,
    slope,
    mcapThreshold,
    router,
    wbnb,
    lockDuration
  );
  await factory.waitForDeployment();

  console.log(`TokenFactory deployed at: ${await factory.getAddress()}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
