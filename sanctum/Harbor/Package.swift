// swift-tools-version:5.9
// Harbor: Sanctum's companion for your Mac. Mirrors the vault's ciphertext and runs night-shift restyles
// through Draw Things. Apple frameworks only (Foundation, CryptoKit, Network, Darwin).
import PackageDescription

let package = Package(
    name: "Harbor",
    platforms: [.macOS(.v14)],
    products: [
        .executable(name: "harbor", targets: ["harbor"]),
        .library(name: "HarborCore", targets: ["HarborCore"]),
    ],
    targets: [
        .target(name: "HarborCore"),
        .executableTarget(name: "harbor", dependencies: ["HarborCore"]),
        .testTarget(name: "HarborCoreTests", dependencies: ["HarborCore"]),
    ]
)
