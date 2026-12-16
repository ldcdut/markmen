// swift-tools-version: 6.0

import PackageDescription

let package = Package(
    name: "Inkfinch",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .library(name: "InkfinchCore", targets: ["InkfinchCore"]),
        .executable(name: "Inkfinch", targets: ["InkfinchApp"])
    ],
    targets: [
        .target(
            name: "InkfinchCore",
            path: "Sources/InkfinchCore"
        ),
        .executableTarget(
            name: "InkfinchApp",
            dependencies: ["InkfinchCore"],
            path: "Sources/InkfinchApp",
            linkerSettings: [
                .linkedFramework("AppKit"),
                .linkedFramework("SwiftUI"),
                .linkedFramework("UniformTypeIdentifiers"),
                .linkedFramework("WebKit")
            ]
        ),
        .testTarget(
            name: "InkfinchCoreTests",
            dependencies: ["InkfinchCore"],
            path: "Tests/InkfinchCoreTests"
        )
    ],
    swiftLanguageModes: [.v5]
)
