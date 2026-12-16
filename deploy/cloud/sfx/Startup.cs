using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using System.Threading;
using System.Threading.Tasks;
using System.Reflection;
using System.IO;

[assembly: AssemblyTitle("柏策云端")]
[assembly: AssemblyDescription("柏策云端 · Windows 客户端")]
[assembly: AssemblyProduct("柏策云端")]
[assembly: AssemblyCompany("Biin")]
[assembly: AssemblyVersion("3.4.3.0")]
[assembly: AssemblyFileVersion("3.4.3.2")]

namespace BiinSetup
{
    internal static class Startup
    {
        [STAThread]
        private static int Main(string[] args)
        {
            AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling",false);
            AppContext.SetSwitch("Switch.System.IO.BlockLongPaths",false);
            if (args.Length == 1 && args[0] == "--verify-archive")
            {
                try
                {
                    Package p = new Package(delegate {}, CancellationToken.None);
                    p.VerifyEmbedded();
                    return 0;
                }
                catch (Exception) { return 2; }
            }
            if (args.Length != 0) return 3;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var form = new StartupForm()) Application.Run(form);
            return 0;
        }
    }
    internal sealed class StartupForm : Form
    {
        private readonly CancellationTokenSource abort = new CancellationTokenSource();
        private readonly Image logo;
        private readonly float scale;
        private string header="正在准备柏策云端", summary="正在检查本机版本";
        private int percent;
        private bool failed,finished;

        internal StartupForm()
        {
            Text = "柏策云端";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            logo = Icon.ToBitmap();
            AutoScaleMode = AutoScaleMode.None;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.White;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            DoubleBuffered = true;
            using (Graphics g = CreateGraphics()) scale = g.DpiX / 96f;
            ClientSize = new Size((int)(492*scale),(int)(222*scale));
            Shown += Start;
        }
        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!finished && e.CloseReason == CloseReason.UserClosing)
            {
                abort.Cancel();e.Cancel=true;summary="正在安全退出"; Invalidate();
            }
            base.OnFormClosing(e);
        }
        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            logo.Dispose();abort.Dispose();base.OnFormClosed(e);
        }
        private async void Start(object sender,EventArgs e)
        {
            string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"BiinDesktop");
            var progress = new Progress<Tuple<int,string>>(item =>
            {
                if (finished || abort.IsCancellationRequested) return;
                percent = item.Item1;
                summary = item.Item2;
                Invalidate();
            });
            try
            {
                string app = await Task.Run(delegate {
                    int old = -1;
                    string prior = null;
                    Package payload = new Package((n,s) =>{
                        if (old != n || prior != s)
                        {
                            ((IProgress<Tuple<int,string>>)progress).Report(Tuple.Create(n,s));
                            old=n;prior=s;
                        }
                    },abort.Token);
                    return payload.Prepare(root);
                });
                abort.Token.ThrowIfCancellationRequested();
                var start = new ProcessStartInfo(app){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(app)};
                foreach (string option in new[]{"ELECTRON_RUN_AS_NODE","ELECTRON_NO_ASAR","NODE_OPTIONS","NODE_PATH","ELECTRON_DISABLE_SECURITY_WARNINGS"})
                    start.EnvironmentVariables.Remove(option);
                using (Process p = Process.Start(start))
                    if (p == null) throw new Problem("请关闭已有的柏策窗口并重试。");
            }
            catch (OperationCanceledException) { }
            catch (Exception ex)
            {
                failed = true;
                header = "暂时无法打开柏策";
                if (ex is Problem) summary=ex.Message;
                else if (ex is InvalidDataException || ex is BadImageFormatException)
                    summary="安装包不完整，已停止启动。请重新下载完整的 Windows 客户端。";
                else if (ex is UnauthorizedAccessException)
                    summary="无法写入本机应用目录。请确认当前 Windows 账号有权使用本地应用数据文件夹。";
                else if (ex is IOException)
                    summary="无法准备本机程序。请检查系统盘剩余空间，或关闭其他柏策窗口后重试。";
                else summary="请确认已安装 .NET Framework 4.8，并重新打开程序。错误类型 " + ex.GetType().Name;
            }
            finally {finished = true;}
            if (!failed) Close(); else Invalidate();
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            Graphics g=e.Graphics;
            g.ScaleTransform(scale,scale);
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.DrawImage(logo,30,24,36,36);
            Color ink=Color.FromArgb(27,48,78);
            Color accent=failed?Color.FromArgb(163,76,36):Color.FromArgb(16,110,94);
            Label(g,"柏策云端",76,29,220,28,17,FontStyle.Bold,ink);
            Label(g,failed?"启动未完成":"Windows 版",373,32,102,24,13,FontStyle.Regular,accent);
            Label(g,header,29,78,412,40,22,FontStyle.Bold,ink);
            Label(g,summary,30,122,failed?430:355,90,14,FontStyle.Regular,Color.FromArgb(76,96,116));
            if (!failed)
            {
                Label(g,percent.ToString()+"%",412,122,58,24,14,FontStyle.Regular,accent);
                using(Brush b=new SolidBrush(Color.FromArgb(223,235,236)))g.FillRectangle(b,32,177,428,5);
                using(Brush b=new SolidBrush(accent))g.FillRectangle(b,32,177,428*percent/100f,5);
            }
        }
        private static void Label(Graphics g,string text,int x,int y,int width,int height,int size,FontStyle style,Color color)
        {
            using (var f=new Font("Microsoft YaHei UI",size,style,GraphicsUnit.Pixel))
            using (var b=new SolidBrush(color)) g.DrawString(text,f,b,new RectangleF(x,y,width,height));
        }
    }
}
