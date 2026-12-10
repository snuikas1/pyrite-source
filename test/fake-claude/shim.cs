// Windows only, for tests: a real .exe that runs claude.mjs under node. The bridge starts `claude` with shell:false,
// and Windows runs only a real executable that way (a .mjs gives EFTYPE; the bridge refuses .cmd, .bat and .ps1).
// test/fake-claude/exe.mjs compiles this file, with a generated Paths class naming node.exe and claude.mjs, using the
// C# compiler that ships with Windows (.NET Framework 4).
//   Arguments: its own command line, minus its own name, is appended verbatim after "<node>" "<claude.mjs>", so
//     nothing is re-quoted and node splits it exactly as this program would have.
//   Stdio: node is started with this process's own stdin, stdout and stderr handles (STARTF_USESTDHANDLES), so it
//     reads and writes the bridge's pipes directly; nothing is copied in between.
//   Exit: this process waits for node and exits with its exit code.
//   Kill: node runs in a job object that kills it when the job's last handle closes, which is when this process ends
//     however it ends (the bridge's taskkill /T /F included), so node never outlives it.
using System;
using System.Runtime.InteropServices;
using System.Text;

static class FakeClaudeShim
{
    [StructLayout(LayoutKind.Sequential)]
    struct StartupInfo
    {
        public int cb;
        public IntPtr lpReserved, lpDesktop, lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2;
        public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInformation
    {
        public IntPtr hProcess, hThread;
        public int dwProcessId, dwThreadId;
    }

    // JOBOBJECT_EXTENDED_LIMIT_INFORMATION, with JOBOBJECT_BASIC_LIMIT_INFORMATION and IO_COUNTERS inlined
    [StructLayout(LayoutKind.Sequential)]
    struct JobLimits
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
        public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount, OtherTransferCount;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    const int STD_INPUT_HANDLE = -10, STD_OUTPUT_HANDLE = -11, STD_ERROR_HANDLE = -12;
    const uint HANDLE_FLAG_INHERIT = 1;
    const int STARTF_USESTDHANDLES = 0x100;
    const uint CREATE_SUSPENDED = 0x4;
    const int JobObjectExtendedLimitInformation = 9;
    const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
    const uint INFINITE = 0xFFFFFFFF;

    [DllImport("kernel32.dll")]
    static extern IntPtr GetCommandLineW();
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern IntPtr GetStdHandle(int which);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateJobObjectW(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref JobLimits info, int size);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcessW(string application, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes,
        bool inheritHandles, uint flags, IntPtr environment, string directory, ref StartupInfo startup, out ProcessInformation info);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool TerminateProcess(IntPtr process, uint code);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint WaitForSingleObject(IntPtr handle, uint ms);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetExitCodeProcess(IntPtr process, out uint code);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr handle);

    // The command line after this program's own name and the blanks that follow it. The C runtime reads the name up
    // to the first space or tab outside double quotes, with no escapes in it.
    static string Arguments(string line)
    {
        int i = 0;
        bool quoted = false;
        while (i < line.Length && (quoted || (line[i] != ' ' && line[i] != '\t')))
        {
            if (line[i] == '"') quoted = !quoted;
            i++;
        }
        while (i < line.Length && (line[i] == ' ' || line[i] == '\t')) i++;
        return line.Substring(i);
    }

    static int Fail(string what)
    {
        Console.Error.WriteLine("fake-claude shim: " + what + " (error " + Marshal.GetLastWin32Error() + ")");
        return 126;
    }

    static int Main()
    {
        string rest = Arguments(Marshal.PtrToStringUni(GetCommandLineW()) ?? "");
        StringBuilder command = new StringBuilder("\"" + Paths.Node + "\" \"" + Paths.Script + "\"" + (rest.Length > 0 ? " " + rest : ""));

        StartupInfo startup = new StartupInfo();
        startup.cb = Marshal.SizeOf(typeof(StartupInfo));
        startup.dwFlags = STARTF_USESTDHANDLES;
        startup.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
        startup.hStdOutput = GetStdHandle(STD_OUTPUT_HANDLE);
        startup.hStdError = GetStdHandle(STD_ERROR_HANDLE);
        // inheritable, so these very handles are valid in node (the bridge's pipes arrive inheritable already)
        foreach (IntPtr h in new IntPtr[] { startup.hStdInput, startup.hStdOutput, startup.hStdError })
            SetHandleInformation(h, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);

        IntPtr job = CreateJobObjectW(IntPtr.Zero, null);
        if (job == IntPtr.Zero) return Fail("CreateJobObject");
        JobLimits limits = new JobLimits();
        limits.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if (!SetInformationJobObject(job, JobObjectExtendedLimitInformation, ref limits, Marshal.SizeOf(typeof(JobLimits)))) return Fail("SetInformationJobObject");

        // suspended until it is in the job, so nothing it does escapes the job
        ProcessInformation node;
        if (!CreateProcessW(Paths.Node, command, IntPtr.Zero, IntPtr.Zero, true, CREATE_SUSPENDED, IntPtr.Zero, null, ref startup, out node)) return Fail("CreateProcess " + Paths.Node);
        if (!AssignProcessToJobObject(job, node.hProcess))
        {
            int error = Fail("AssignProcessToJobObject");
            TerminateProcess(node.hProcess, 1);
            return error;
        }
        ResumeThread(node.hThread);
        CloseHandle(node.hThread);
        WaitForSingleObject(node.hProcess, INFINITE);
        uint code;
        if (!GetExitCodeProcess(node.hProcess, out code)) return Fail("GetExitCodeProcess");
        return unchecked((int)code);
    }
}
