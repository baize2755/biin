using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Security.Principal;
using System.Threading;
using System.Windows.Forms;
using System.Text;
using Microsoft.Win32;

// Product.Name, Product.Id and assembly version attributes are supplied at build time.
namespace Biin {
    static class TrayHost {
        public static void Error(string message) {
            MessageBox.Show(message, Product.Name, MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
        [STAThread]
        public static int Main() {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string sid = WindowsIdentity.GetCurrent().User.Value;
            string identity = @"Local\Biin." + Product.Id + "." + sid;
            bool first;
            try {
                using (var wake = new EventWaitHandle(false, EventResetMode.AutoReset, identity + ".show"))
                using (var single = new Mutex(true, identity + ".owner", out first)) {
                    if (!first) { wake.Set(); return 0; }
                    try {
                        using (var runner = new Runner(wake)) Application.Run(runner);
                    } finally { single.ReleaseMutex(); }
                }
                return 0;
            } catch (Exception e) {
                Error("无法启动，请在系统设置中修复或重新安装此应用。已有资料会保留。\n\n错误类别  " + e.GetType().Name);
                return 1;
            }
        }
    }

    // The Node worker continues when the browser closes. Its input pipe doubles as
    // the parent lifetime signal: EOF and quit both trigger graceful service shutdown.
    sealed class Runner : ApplicationContext {
        readonly Process worker = new Process();
        readonly EventWaitHandle wake;
        readonly NotifyIcon icon = new NotifyIcon();
        readonly ContextMenuStrip menu = new ContextMenuStrip();
        readonly System.Windows.Forms.Timer poll = new System.Windows.Forms.Timer();
        readonly Icon artwork;
        Icon customArtwork;
        readonly ToolStripItem openItem;
        string displayName=Product.Name, lastBrand="";
        DateTime brandCheck=DateTime.MinValue, iconWrite=DateTime.MinValue;
        bool stopping;
        int shutdownTicks;
        public Runner(EventWaitHandle openSignal) {
            wake = openSignal;
            string folder = AppDomain.CurrentDomain.BaseDirectory;
            string node = Path.Combine(folder, "node.exe");
            string script = Path.Combine(folder, "install", "launch.cjs");
            if (!File.Exists(node) || !File.Exists(script)) throw new FileNotFoundException();
            artwork = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            openItem=menu.Items.Add("打开" + Product.Name, null, (s,e) => Send("open"));
            if (Product.Id != "local")
                menu.Items.Add("切换服务器", null, (s,e) => Send("settings"));
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出", null, (s,e) => Quit());
            icon.Icon = artwork;
            icon.Text = Product.Name;
            icon.ContextMenuStrip = menu;
            icon.DoubleClick += (s,e) => Send("open");
            UpdateBrand();
            var config = new ProcessStartInfo {
                FileName = node, Arguments = "install/launch.cjs", WorkingDirectory = folder,
                UseShellExecute = false, CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden, RedirectStandardInput = true,
                RedirectStandardOutput = true, RedirectStandardError = true
            };
            config.EnvironmentVariables.Remove("NODE_OPTIONS");
            config.EnvironmentVariables.Remove("NODE_PATH");
            config.EnvironmentVariables.Remove("NODE_TLS_REJECT_UNAUTHORIZED");
            config.EnvironmentVariables["BIIN_TRAY"] = "1";
            worker.StartInfo = config;
            if (!worker.Start()) throw new InvalidOperationException();
            // Do not persist logs: activation links must not be disclosed in files or dialogs.
            worker.BeginErrorReadLine();
            worker.BeginOutputReadLine();
            icon.Visible = true;
            SystemEvents.SessionEnding += Ending;
            poll.Interval = 300;
            poll.Tick += OnTick;
            poll.Start();
        }
        void Ending(object sender, SessionEndingEventArgs args) { Send("quit"); }
        void Send(string command) {
            if (stopping) return;
            try {
                if (worker.HasExited) return;
                byte[] data = Encoding.ASCII.GetBytes(command + "\n");
                Stream input = worker.StandardInput.BaseStream;
                input.Write(data,0,data.Length);
                input.Flush();
            } catch (InvalidOperationException) { }
              catch (IOException) { }
        }
        void UpdateBrand() {
            if(Product.Id=="hub" || stopping || DateTime.UtcNow < brandCheck) return;
            brandCheck=DateTime.UtcNow.AddSeconds(2);
            string d=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".biin-desktop",Product.Id);
            try {
                string nameFile=Path.Combine(d,"brand-name.txt");
                string brand=File.Exists(nameFile)&&new FileInfo(nameFile).Length<=256?File.ReadAllText(nameFile,Encoding.UTF8).Trim():"";
                if(brand.Length>40||Array.Exists(brand.ToCharArray(),Char.IsControl))brand="";
                if(brand!=lastBrand){lastBrand=brand;displayName=String.IsNullOrEmpty(brand)?Product.Name:brand;icon.Text=displayName;openItem.Text="打开"+displayName;}
                string ico=Path.Combine(d,"brand.ico");
                DateTime write=File.Exists(ico)?File.GetLastWriteTimeUtc(ico):DateTime.MinValue;
                if(write!=iconWrite){
                    Icon next=null;
                    if(write!=DateTime.MinValue&&new FileInfo(ico).Length<=1048598)using(var stream=File.OpenRead(ico))using(var custom=new Icon(stream)){next=(Icon)custom.Clone();}
                    icon.Icon=next??artwork;
                    if(customArtwork!=null)customArtwork.Dispose();customArtwork=next;iconWrite=write;
                }
            } catch(IOException){} catch(UnauthorizedAccessException){} catch(ArgumentException){}
        }
        void Quit() {
            if (stopping) return;
            if (MessageBox.Show("请先保存正在编辑的内容。退出后可双击桌面图标再次打开。",
                "退出" + displayName + "？",MessageBoxButtons.OKCancel,MessageBoxIcon.Question,
                MessageBoxDefaultButton.Button2) != DialogResult.OK) return;
            Send("quit");
            stopping = true;
            try { worker.StandardInput.Close(); } catch(IOException) { }
            icon.Text = displayName + " · 正在退出";
            menu.Enabled = false;
        }
        void OnTick(object sender, EventArgs args) {
            UpdateBrand();
            if (worker.HasExited) {
                poll.Stop();
                icon.Visible = false;
                if (!stopping && worker.ExitCode != 0) {
                    TrayHost.Error("服务未能继续运行。请检查系统时间、可用磁盘空间和本机端口占用，关闭其他副本后重试。\n\n退出代码  " + worker.ExitCode);
                }
                ExitThread();
                return;
            }
            if (wake.WaitOne(0)) Send("open");
            if (stopping && ++shutdownTicks == 40)
                icon.ShowBalloonTip(6000, Product.Name, "正在等待服务保存并关闭。请不要强制结束进程。", ToolTipIcon.Info);
        }
        protected override void Dispose(bool disposing) {
            if (disposing) {
                SystemEvents.SessionEnding -= Ending;
                poll.Dispose();
                icon.Visible = false;
                icon.Dispose();
                menu.Dispose();
                artwork.Dispose();
                if(customArtwork!=null)customArtwork.Dispose();
                worker.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
