// swift-tools-version: 6.0

import PackageDescription

let package = Package(
    name: "Markmen",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .library(name: "MarkmenCore", targets: ["MarkmenCore"]),
        .executable(name: "Markmen", targets: ["MarkmenApp"])
    ],
    targets: [
        .target(
            name: "MarkmenCore",
            path: "Sources/MarkmenCore"
        ),
        .executableTarget(
            name: "MarkmenApp",
            dependencies: ["MarkmenCore"],
            path: "Sources/MarkmenApp",
            linkerSettings: [
                .linkedFramework("AppKit"),
                .linkedFramework("SwiftUI"),
                .linkedFramework("UniformTypeIdentifiers"),
                .linkedFramework("WebKit")
            ]
        ),
        .testTarget(
            name: "MarkmenCoreTests",
            dependencies: ["MarkmenCore"],
            path: "Tests/MarkmenCoreTests"
        )
    ],
    swiftLanguageModes: [.v5]
)
