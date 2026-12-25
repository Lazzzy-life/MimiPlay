using System;
using System.Windows.Forms;

namespace MimiPlay;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        MainForm.LogStartup("Program.Main enter");
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, args) => MainForm.LogStartup("ThreadException: " + args.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, args) => MainForm.LogStartup("UnhandledException: " + args.ExceptionObject);
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
    }
}
