// Test networks, and no others. The contracts have the same list. `other` is a node of
// somebody else: a monitor asks both, because one that lies cannot be found out alone.
export const NETWORKS = {
  11155111: {
    name: "Sepolia",
    rpc: "https://ethereum-sepolia-rpc.publicnode.com",
    other: "https://sepolia.gateway.tenderly.co",
    explorer: "https://sepolia.etherscan.io/tx/",
  },
  84532: {
    name: "Base Sepolia",
    rpc: "https://sepolia.base.org",
    other: "https://base-sepolia-rpc.publicnode.com",
    explorer: "https://sepolia.basescan.org/tx/",
  },
  11155420: {
    name: "OP Sepolia",
    rpc: "https://sepolia.optimism.io",
    other: "https://optimism-sepolia-rpc.publicnode.com",
    explorer: "https://sepolia-optimism.etherscan.io/tx/",
  },
  421614: {
    name: "Arbitrum Sepolia",
    rpc: "https://sepolia-rollup.arbitrum.io/rpc",
    other: "https://arbitrum-sepolia-rpc.publicnode.com",
    explorer: "https://sepolia.arbiscan.io/tx/",
  },
  31337: { name: "a local network", rpc: "http://127.0.0.1:8545", explorer: null },
};
