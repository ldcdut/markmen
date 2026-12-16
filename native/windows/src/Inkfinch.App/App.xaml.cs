using System.Diagnostics.CodeAnalysis;
using Inkfinch.App.Services;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Xaml;
using Microsoft.Windows.AppLifecycle;
using Windows.Storage;
using AppDataPaths = Inkfinch.Core.Services.AppDataPaths;

namespace Inkfinch.App;

public partial class App : Application
{
    private static readonly object ActivationGate = new();
    private static readonly Queue<AppActivationArguments> PendingActivations = new();
    private static App? _activeInstance;
    private static AppActivationArguments? _initialActivation;

    private DispatcherQueue? _dispatcherQueue;
    private MainWindow? _window;

    public App()
    {
        InitializeComponent();
        UnhandledException += OnUnhandledException;
    }

    internal static void SetInitialActivation(AppActivationArguments? activation)
    {
        lock (ActivationGate)
        {
            _initialActivation = activation;
        }
    }

    internal static void NotifyActivated(AppActivationArguments activation)
    {
        ArgumentNullException.ThrowIfNull(activation);
        App? instance;
        DispatcherQueue? dispatcher;
        lock (ActivationGate)
        {
            instance = _activeInstance;
            dispatcher = instance?._dispatcherQueue;
            if (instance is null || dispatcher is null)
            {
                PendingActivations.Enqueue(activation);
                return;
            }
        }

        if (!dispatcher.TryEnqueue(() => instance.HandleActivationOnUiThread(activation)))
        {
            WriteErrorLog(
                "无法调度文件激活。",
                new InvalidOperationException("UI dispatcher rejected the activation request."));
        }
    }

    protected override void OnLaunched(Microsoft.UI.Xaml.LaunchActivatedEventArgs args)
    {
        _dispatcherQueue = DispatcherQueue.GetForCurrentThread()
            ?? throw new InvalidOperationException("UI dispatcher is unavailable.");
        var initialPaths = BuildInitialPaths();
        lock (ActivationGate)
        {
            _activeInstance = this;
        }

        _window = new MainWindow(initialPaths);
        _window.Closed += OnWindowClosed;
        _window.Activate();
        FlushPendingActivations();
    }

    internal static void WriteErrorLog(string context, Exception exception)
    {
        try
        {
            Directory.CreateDirectory(AppDataPaths.Directory);
            File.AppendAllText(
                Path.Combine(AppDataPaths.Directory, "error.log"),
                $"[{DateTimeOffset.Now:O}] {context}\n{exception}\n\n");
        }
        catch (Exception logException) when (
            logException is IOException or UnauthorizedAccessException)
        {
            System.Diagnostics.Debug.WriteLine(exception);
            System.Diagnostics.Debug.WriteLine(logException);
        }
    }

    private static void OnUnhandledException(
        object sender,
        Microsoft.UI.Xaml.UnhandledExceptionEventArgs args)
    {
        args.Handled = true;
        WriteErrorLog("Unhandled exception", args.Exception);
    }

    private static IReadOnlyList<string> BuildInitialPaths()
    {
        AppActivationArguments? activation;
        lock (ActivationGate)
        {
            activation = _initialActivation;
            _initialActivation = null;
        }

        var startupPaths = CommandLinePaths.Build(Environment.GetCommandLineArgs());
        return CommandLinePaths.Merge(ExtractActivationPaths(activation), startupPaths);
    }

    private void FlushPendingActivations()
    {
        AppActivationArguments[] pending;
        lock (ActivationGate)
        {
            pending = PendingActivations.ToArray();
            PendingActivations.Clear();
        }

        foreach (var activation in pending)
        {
            HandleActivationOnUiThread(activation);
        }
    }

    private void HandleActivationOnUiThread(AppActivationArguments activation)
    {
        var paths = ExtractActivationPaths(activation);
        if (paths.Count == 0 || _window is null)
        {
            return;
        }

        _window.Activate();
        _ = OpenActivationPathsAsync(paths);
    }

    private async Task OpenActivationPathsAsync(IReadOnlyList<string> paths)
    {
        var window = _window;
        if (window is null)
        {
            return;
        }

        try
        {
            await window.OpenPathsAsync(paths);
        }
        catch (Exception exception) when (
            exception is IOException
                or UnauthorizedAccessException
                or ArgumentException
                or InvalidOperationException)
        {
            WriteErrorLog("打开激活文件失败。", exception);
        }
    }

    private void OnWindowClosed(object sender, WindowEventArgs args)
    {
        _window = null;
    }

    [SuppressMessage(
        "Design",
        "CA1031:Do not catch general exception types",
        Justification = "Malformed activation payloads must not prevent Inkfinch from starting.")]
    private static IReadOnlyList<string> ExtractActivationPaths(
        AppActivationArguments? activation)
    {
        if (activation is null)
        {
            return [];
        }

        try
        {
            switch (activation.Kind)
            {
                case ExtendedActivationKind.File
                    when activation.Data is
                        Windows.ApplicationModel.Activation.FileActivatedEventArgs fileArgs:
                    return CommandLinePaths.FromFilePaths(
                        fileArgs.Files
                            .OfType<StorageFile>()
                            .Select(file => file.Path));
                case ExtendedActivationKind.Launch
                    when activation.Data is
                        Windows.ApplicationModel.Activation.LaunchActivatedEventArgs launchArgs:
                    return CommandLinePaths.Parse(
                        launchArgs.Arguments,
                        Environment.CurrentDirectory);
                case ExtendedActivationKind.CommandLineLaunch
                    when activation.Data is
                        Windows.ApplicationModel.Activation.CommandLineActivatedEventArgs commandArgs:
                    var operation = commandArgs.Operation;
                    return CommandLinePaths.Parse(
                        operation.Arguments,
                        operation.CurrentDirectoryPath);
                default:
                    return [];
            }
        }
        catch (Exception exception)
        {
            WriteErrorLog("解析激活参数失败。", exception);
            return [];
        }
    }
}
