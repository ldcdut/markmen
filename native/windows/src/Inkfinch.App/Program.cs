using System.Diagnostics.CodeAnalysis;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Xaml;
using Microsoft.Windows.AppLifecycle;

namespace Inkfinch.App;

internal static class Program
{
    private const string InstanceKey = "io.inkfinch.reader";
    private static AppInstance? _primaryInstance;

    [STAThread]
    private static void Main()
    {
        WinRT.ComWrappersSupport.InitializeComWrappers();
        var activation = GetInitialActivation();
        App.SetInitialActivation(activation);
        if (TryRedirectToPrimaryInstance(activation))
        {
            return;
        }

        Application.Start(_ =>
        {
            var context = new DispatcherQueueSynchronizationContext(
                DispatcherQueue.GetForCurrentThread());
            SynchronizationContext.SetSynchronizationContext(context);
            var application = new App();
            GC.KeepAlive(application);
        });
    }

    [SuppressMessage(
        "Design",
        "CA1031:Do not catch general exception types",
        Justification = "Activation failures should fall back to a normal application launch.")]
    private static AppActivationArguments? GetInitialActivation()
    {
        try
        {
            return AppInstance.GetCurrent().GetActivatedEventArgs();
        }
        catch (Exception exception)
        {
            App.WriteErrorLog("读取初始激活参数失败。", exception);
            return null;
        }
    }

    [SuppressMessage(
        "Design",
        "CA1031:Do not catch general exception types",
        Justification = "Single-instance registration is best-effort and must not block startup.")]
    private static bool TryRedirectToPrimaryInstance(
        AppActivationArguments? activation)
    {
        AppInstance keyInstance;
        try
        {
            keyInstance = AppInstance.FindOrRegisterForKey(InstanceKey);
        }
        catch (Exception exception)
        {
            App.WriteErrorLog("单实例注册失败，将以独立实例启动。", exception);
            return false;
        }

        if (keyInstance.IsCurrent)
        {
            _primaryInstance = keyInstance;
            keyInstance.Activated += OnActivated;
            return false;
        }

        if (activation is null)
        {
            return false;
        }

        try
        {
            Task.Run(() => keyInstance.RedirectActivationToAsync(activation).AsTask())
                .GetAwaiter()
                .GetResult();
            return true;
        }
        catch (Exception exception)
        {
            App.WriteErrorLog("将激活请求转发到主实例失败。", exception);
            return false;
        }
    }

    private static void OnActivated(object? sender, AppActivationArguments args)
    {
        if (_primaryInstance is null)
        {
            return;
        }

        App.NotifyActivated(args);
    }
}
