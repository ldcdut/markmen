import Foundation

public enum DocumentSession {
    public static func openingFile(
        _ newTab: DocumentTab,
        in tabs: [DocumentTab]
    ) -> [DocumentTab] {
        if tabs.count == 1,
           tabs[0].id == "welcome",
           !tabs[0].isDirty {
            return [newTab]
        }
        return tabs + [newTab]
    }

    public static func closingTab(
        _ id: String,
        from tabs: [DocumentTab],
        activeTabID: String
    ) -> (tabs: [DocumentTab], activeTabID: String) {
        guard let index = tabs.firstIndex(where: { $0.id == id }) else {
            return (tabs, activeTabID)
        }
        var remaining = tabs
        remaining.remove(at: index)
        if remaining.isEmpty {
            let replacement = DocumentTab()
            return ([replacement], replacement.id)
        }
        let nextActiveID: String
        if activeTabID == id {
            nextActiveID = remaining[min(index, remaining.count - 1)].id
        } else {
            nextActiveID = activeTabID
        }
        return (remaining, nextActiveID)
    }

    public static func lastFile(
        activeTabID: String,
        tabs: [DocumentTab]
    ) -> String? {
        tabs.first(where: { $0.id == activeTabID })?.path
    }

    public static func shouldAutoSave(
        _ tab: DocumentTab,
        enabled: Bool
    ) -> Bool {
        enabled && tab.path != nil && tab.isDirty
    }
}
