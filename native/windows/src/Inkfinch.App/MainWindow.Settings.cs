using Inkfinch.Core.Models;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Inkfinch.App;

public sealed partial class MainWindow
{
    private readonly SemaphoreSlim _settingsSaveGate = new(1, 1);
    private CancellationTokenSource? _settingsSaveCancellation;

    private async void OnSettingsClick(object sender, RoutedEventArgs e) =>
        await ShowSettingsAsync();

    private async Task ShowSettingsAsync()
    {
        var current = _settings.Preferences.Clone();
        var themeBox = new ComboBox
        {
            ItemsSource = ThemeNames.All,
            SelectedItem = ThemeNames.Normalize(current.Theme),
            HorizontalAlignment = HorizontalAlignment.Stretch
        };
        var fontSizeBox = new NumberBox
        {
            Minimum = 12,
            Maximum = 28,
            Value = current.FontSize,
            SmallChange = 1,
            LargeChange = 2
        };
        var contentWidthBox = new NumberBox
        {
            Minimum = 520,
            Maximum = 1200,
            Value = current.ContentWidth,
            SmallChange = 20,
            LargeChange = 60
        };
        var autoSaveSwitch = new ToggleSwitch { IsOn = current.AutoSave };
        var autoPairSwitch = new ToggleSwitch { IsOn = current.AutoPair };
        var smartQuotesSwitch = new ToggleSwitch { IsOn = current.SmartQuotes };
        var spellCheckSwitch = new ToggleSwitch { IsOn = current.SpellCheck };
        var restoreSessionSwitch = new ToggleSwitch { IsOn = current.RestoreSession };
        var autoCheckUpdatesSwitch = new ToggleSwitch { IsOn = current.AutoCheckUpdates };
        var followSystemSwitch = new ToggleSwitch { IsOn = current.FollowSystem };

        var panel = new StackPanel { Spacing = 12 };
        panel.Children.Add(CreateField("阅读主题", themeBox));
        panel.Children.Add(CreateField("正文字号（12–28）", fontSizeBox));
        panel.Children.Add(CreateField("内容宽度（520–1200）", contentWidthBox));
        panel.Children.Add(CreateSwitchField("自动保存", autoSaveSwitch));
        panel.Children.Add(CreateSwitchField("自动补全括号与引号", autoPairSwitch));
        panel.Children.Add(CreateSwitchField("智能引号", smartQuotesSwitch));
        panel.Children.Add(CreateSwitchField("拼写检查", spellCheckSwitch));
        panel.Children.Add(CreateSwitchField("恢复上次会话", restoreSessionSwitch));
        panel.Children.Add(
            CreateSwitchField("自动检查更新（每 24 小时最多一次）", autoCheckUpdatesSwitch));
        panel.Children.Add(CreateSwitchField("跟随系统切换深色主题", followSystemSwitch));

        var dialog = new ContentDialog
        {
            XamlRoot = RootGrid.XamlRoot,
            Title = "偏好设置",
            Content = new ScrollViewer
            {
                MaxHeight = 540,
                Content = panel,
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto
            },
            PrimaryButtonText = "应用",
            CloseButtonText = "取消",
            DefaultButton = ContentDialogButton.Primary
        };

        if (await ShowDialogSerializedAsync(dialog) != ContentDialogResult.Primary)
        {
            return;
        }

        var preferences = _settings.Preferences;
        preferences.Theme = ThemeNames.Normalize(themeBox.SelectedItem as string);
        preferences.FontSize = double.IsNaN(fontSizeBox.Value)
            ? current.FontSize
            : fontSizeBox.Value;
        preferences.ContentWidth = double.IsNaN(contentWidthBox.Value)
            ? current.ContentWidth
            : contentWidthBox.Value;
        preferences.AutoSave = autoSaveSwitch.IsOn;
        preferences.AutoPair = autoPairSwitch.IsOn;
        preferences.SmartQuotes = smartQuotesSwitch.IsOn;
        preferences.SpellCheck = spellCheckSwitch.IsOn;
        preferences.RestoreSession = restoreSessionSwitch.IsOn;
        preferences.AutoCheckUpdates = autoCheckUpdatesSwitch.IsOn;
        preferences.FollowSystem = followSystemSwitch.IsOn;
        preferences.Normalize();

        var autoSaveChanged = preferences.AutoSave != current.AutoSave;
        ApplyTheme();
        ApplyPreferencesToUi();
        ScheduleSettingsSave();
        if (autoSaveChanged)
        {
            if (preferences.AutoSave)
            {
                RescheduleAutoSaves();
            }
            else
            {
                await _autosave.CancelAllAsync();
            }
        }

        await SendPreferencesAsync();
    }

    private static StackPanel CreateField(string label, FrameworkElement control)
    {
        var panel = new StackPanel { Spacing = 4 };
        panel.Children.Add(new TextBlock { Text = label });
        panel.Children.Add(control);
        return panel;
    }

    private static StackPanel CreateSwitchField(string label, ToggleSwitch toggleSwitch)
    {
        var panel = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            Spacing = 12
        };
        panel.Children.Add(toggleSwitch);
        panel.Children.Add(new TextBlock
        {
            Text = label,
            VerticalAlignment = VerticalAlignment.Center
        });
        return panel;
    }

    private void ScheduleSettingsSave()
    {
        _settingsSaveCancellation?.Cancel();
        _settingsSaveCancellation = new CancellationTokenSource();
        var cancellationToken = _settingsSaveCancellation.Token;
        _ = Task.Run(async () =>
        {
            try
            {
                await Task.Delay(300, cancellationToken);
                DispatcherQueue.TryEnqueue(async () =>
                {
                    if (cancellationToken.IsCancellationRequested)
                    {
                        return;
                    }

                    try
                    {
                        await SaveSettingsSerializedAsync(cancellationToken);
                    }
                    catch (Exception exception) when (
                        exception is IOException
                            or UnauthorizedAccessException
                            or OperationCanceledException)
                    {
                        if (exception is not OperationCanceledException)
                        {
                            ShowMessage($"保存设置失败：{exception.Message}");
                        }
                    }
                });
            }
            catch (OperationCanceledException)
            {
                // A newer change superseded this save.
            }
        }, cancellationToken);
    }

    private async Task SaveSettingsSerializedAsync(CancellationToken cancellationToken)
    {
        await _settingsSaveGate.WaitAsync(cancellationToken);
        try
        {
            cancellationToken.ThrowIfCancellationRequested();
            await _settingsStore.SaveAsync(_settings, cancellationToken);
        }
        finally
        {
            _settingsSaveGate.Release();
        }
    }
}
