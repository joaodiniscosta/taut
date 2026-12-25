// Test networks, and no others. The contracts have the same list.
export const NETWORKS = {
  11155111: { name: "Sepolia", rpc: "https://ethereum-sepolia-rpc.publicnode.com", explorer: "https://sepolia.etherscan.io/tx/" },
  84532: { name: "Base Sepolia", rpc: "https://sepolia.base.org", explorer: "https://sepolia.basescan.org/tx/" },
  11155420: { name: "OP Sepolia", rpc: "https://sepolia.optimism.io", explorer: "https://sepolia-optimism.etherscan.io/tx/" },
  421614: { name: "Arbitrum Sepolia", rpc: "https://sepolia-rollup.arbitrum.io/rpc", explorer: "https://sepolia.arbiscan.io/tx/" },
  31337: { name: "a local network", rpc: "http://127.0.0.1:8545", explorer: null },
};
