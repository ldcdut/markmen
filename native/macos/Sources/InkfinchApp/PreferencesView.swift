import InkfinchCore
import SwiftUI

struct PreferencesView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                PreferenceSection(title: "外观") {
                    Picker("阅读主题", selection: preferenceBinding(\.theme)) {
                        ForEach(ThemeName.allCases) { theme in
                            Text(theme.rawValue).tag(theme)
                        }
                    }
                    Toggle("跟随系统外观", isOn: preferenceBinding(\.followSystem))
                }

                PreferenceSection(title: "排版") {
                    HStack(spacing: 12) {
                        Text("正文字号")
                        Slider(
                            value: preferenceBinding(\.fontSize),
                            in: 11...30,
                            step: 1
                        )
                        Text("\(Int(model.preferences.fontSize)) pt")
                            .monospacedDigit()
                            .frame(width: 46, alignment: .trailing)
                    }
                    HStack(spacing: 12) {
                        Text("内容宽度")
                        Slider(
                            value: preferenceBinding(\.contentWidth),
                            in: 520...1200,
                            step: 20
                        )
                        Text("\(Int(model.preferences.contentWidth)) px")
                            .monospacedDigit()
                            .frame(width: 58, alignment: .trailing)
                    }
                }

                PreferenceSection(title: "编辑") {
                    Toggle("自动配对括号与引号", isOn: preferenceBinding(\.autoPair))
                    Toggle("智能引号", isOn: preferenceBinding(\.smartQuotes))
                    Toggle("拼写检查", isOn: preferenceBinding(\.spellCheck))
                }

                PreferenceSection(title: "文件与会话") {
                    Toggle("自动保存已打开的文件", isOn: preferenceBinding(\.autoSave))
                    Toggle("启动时恢复上次文档", isOn: preferenceBinding(\.restoreSession))
                    Toggle("显示侧边栏", isOn: preferenceBinding(\.showSidebar))
                }

                PreferenceSection(title: "更新") {
                    Toggle(
                        "自动检查更新",
                        isOn: preferenceBinding(\.autoCheckUpdates)
                    )
                    Text("每 24 小时访问一次 GitHub Releases。仅提示新版本，不会自动下载或安装。")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                }

                HStack {
                    Spacer()
                    Button("恢复默认设置") {
                        model.resetPreferences()
                    }
                }
            }
            .padding(24)
        }
        .frame(width: 520, height: 500)
    }

    private func preferenceBinding<T>(
        _ keyPath: WritableKeyPath<Preferences, T>
    ) -> Binding<T> {
        Binding(
            get: { model.preferences[keyPath: keyPath] },
            set: { newValue in
                model.updatePreferences { preferences in
                    preferences[keyPath: keyPath] = newValue
                }
            }
        )
    }
}

private struct PreferenceSection<Content: View>: View {
    let title: String
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 11) {
            Text(title)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(.secondary)
            VStack(alignment: .leading, spacing: 10) {
                content
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: 10)
                    .fill(Color.primary.opacity(0.035))
            )
        }
    }
}
