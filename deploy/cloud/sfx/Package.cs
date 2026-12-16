using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace BiinSetup
{
    sealed class Problem : Exception
    {
        internal Problem(string message) : base(message) { }
    }

    internal sealed class Package
    {
        internal const string Entry = "柏策.exe";
        internal string Digest {get; private set;}
        private readonly Dictionary<string, Record> manifest =
            new Dictionary<string, Record>(StringComparer.OrdinalIgnoreCase);
        private readonly HashSet<string> dirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        private readonly Action<int,string> status;
        private readonly CancellationToken abort;
        private readonly byte[] buffer = new byte[1024 * 128];
        private long total;
        private sealed class Record { internal long Size; internal string Hash; }
        private static void Require(bool test)
        {
            if (!test) throw new InvalidDataException("Package verification failed.");
        }
        private static Stream Asset(string name)
        {
            Stream data = Assembly.GetExecutingAssembly().GetManifestResourceStream("Biin." + name);
            Require(data != null && data.CanSeek);
            return data;
        }

        internal Package(Action<int,string> report, CancellationToken cancellation)
        {
            status = report; abort = cancellation;
            using (var reader = new StreamReader(Asset("Index"), new UTF8Encoding(false,true), false))
            {
                Digest = reader.ReadLine();
                Require(IsHash(Digest));
                string line;
                while ((line = reader.ReadLine()) != null)
                {
                    abort.ThrowIfCancellationRequested();
                    string[] field = line.Split('\t');
                    Require(field.Length == 3 && IsHash(field[0]));
                    long size = Int64.Parse(field[1],NumberStyles.None,CultureInfo.InvariantCulture);
                    Require(size >= 0 && size <= 2147483648L && manifest.Count < 120000);
                    string name = Normal(field[2]);
                    Require(!manifest.ContainsKey(name) && !dirs.Contains(name));
                    manifest.Add(name,new Record{Size=size, Hash=field[0]});
                    total = checked(total + size);
                    Require(total < 8589934592L);
                    string parent = Path.GetDirectoryName(name);
                    while (!String.IsNullOrEmpty(parent))
                    {
                        Require(!manifest.ContainsKey(parent));
                        dirs.Add(parent);
                        parent = Path.GetDirectoryName(parent);
                    }
                }
            }
            Require(manifest.ContainsKey(Entry) && manifest[Entry].Size > 0 && total > 0);
            Require(manifest.ContainsKey(@"resources\app\package.json") || manifest.ContainsKey(@"resources\app.asar"));
        }
        private static bool IsHash(string s)
        {
            if (s == null || s.Length != 64) return false;
            foreach (char c in s) if (!(c >= '0' && c <= '9' || c >= 'a' && c <= 'f')) return false;
            return true;
        }
        internal static string Normal(string file)
        {
            Require(!String.IsNullOrEmpty(file) && !Path.IsPathRooted(file) && file.Length <= 2048);
            string value = file.Replace('/','\\');
            foreach (string part in value.Split('\\'))
            {
                Require(part.Length > 0 && part.Length < 256 && !part.EndsWith(".",StringComparison.Ordinal)
                    && !part.EndsWith(" ",StringComparison.Ordinal) && part.IndexOfAny(Path.GetInvalidFileNameChars()) < 0);
                string key = part.Split('.')[0].TrimEnd(' ').ToUpperInvariant();
                Require(key != "CON" && key != "NUL" && key != "AUX" && key != "PRN" && key != "CONIN$" && key != "CONOUT$");
                Require(!(key.Length == 4 && (key.StartsWith("COM",StringComparison.Ordinal) || key.StartsWith("LPT",StringComparison.Ordinal))
                    && "0123456789¹²³".IndexOf(key[3]) >= 0));
            }
            return value;
        }
        private static string SafePath(string root,string name)
        {
            string file = Path.GetFullPath(Path.Combine(root,name));
            Require(file.StartsWith(root + Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase));
            return file;
        }
        private static void NoLink(string path)
        {
            Require((File.GetAttributes(path) & FileAttributes.ReparsePoint) == 0);
        }
        private static void CreateParent(string root,string path)
        {
            NoLink(root);
            var parent = Path.GetDirectoryName(path);
            if (String.IsNullOrEmpty(parent)) return;
            string current = root;
            foreach (string part in parent.Split('\\'))
            {
                current = Path.Combine(current,part);
                Directory.CreateDirectory(current);
                NoLink(current);
            }
        }
        private void HashAndCopy(Stream source,Stream output,long size,string expected,long done,int at,int span,string message)
        {
            long copied = 0;
            int prev = -1;
            using (var sha = new SHA256Cng())
            {
                int n;
                while ((n = source.Read(buffer,0,buffer.Length)) > 0)
                {
                    abort.ThrowIfCancellationRequested();
                    copied += n;
                    Require(copied <= size);
                    if (output != null) output.Write(buffer,0,n);
                    sha.TransformBlock(buffer,0,n,null,0);
                    int value = at + (int)((Math.Max(done,0L) + copied) * span / (done < 0 ? Math.Max(size,1) : total));
                    if (value != prev) { status(value,message); prev = value; }
                }
                sha.TransformFinalBlock(buffer,0,0);
                Require(copied == size && BitConverter.ToString(sha.Hash).Replace("-","").ToLowerInvariant() == expected);
            }
        }
        private void Extract(string target)
        {
            using (Stream payload = Asset("Payload"))
            {
                status(1,"正在核对安装包");
                HashAndCopy(payload,null,payload.Length,Digest,-1,1,14,"正在核对安装包");
                payload.Position = 0;
                using (ZipArchive zip = new ZipArchive(payload,ZipArchiveMode.Read,true,new UTF8Encoding(false,true)))
                {
                    long done = 0;
                    HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    foreach (ZipArchiveEntry e in zip.Entries)
                    {
                        abort.ThrowIfCancellationRequested();
                        string path = e.FullName;
                        bool dir = path.EndsWith("/",StringComparison.Ordinal) || path.EndsWith("\\",StringComparison.Ordinal);
                        string key = Normal(dir ? path.Substring(0,path.Length - 1) : path);
                        if (dir) { Require(e.Length == 0 && !manifest.ContainsKey(key)); continue; }
                        Record r;
                        Require(seen.Add(key) && manifest.ContainsKey(key));
                        r = manifest[key];
                        Require(r.Size == e.Length);
                        using (var input = e.Open())
                        {
                            if (target == null) HashAndCopy(input,null,r.Size,r.Hash,done,15,85,"正在验证应用文件");
                            else
                            {
                                CreateParent(target,key);
                                using (var output = new FileStream(SafePath(target,key),FileMode.CreateNew,FileAccess.Write,FileShare.None,131072))
                                    HashAndCopy(input,output,r.Size,r.Hash,done,15,57,"正在准备应用文件");
                            }
                        }
                        done += r.Size;
                    }
                    Require(seen.Count == manifest.Count && done == total);
                }
            }
        }
        private void Verify(string target,int start)
        {
            int count = 0; long done = 0;
            Stack<string> pending = new Stack<string>();
            pending.Push(target);
            while(pending.Count > 0)
            {
                string folder = pending.Pop();
                NoLink(folder);
                foreach (string file in Directory.EnumerateFileSystemEntries(folder))
                {
                    abort.ThrowIfCancellationRequested();
                    NoLink(file);
                    string key = file.Substring(target.Length+1);
                    if (Directory.Exists(file)) { Require(dirs.Contains(key));pending.Push(file);continue; }
                    Require(manifest.ContainsKey(key));
                    var r = manifest[key];
                    using (var stream = new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read,131072,FileOptions.SequentialScan))
                        HashAndCopy(stream,null,r.Size,r.Hash,done,start,98-start,"正在核验本机程序");
                    count++; done += r.Size;
                }
            }
            Require(count == manifest.Count && done == total);
        }
        internal void VerifyEmbedded() { Extract(null); }
        internal string Prepare(string root)
        {
            root = Path.GetFullPath(root);
            Directory.CreateDirectory(root);
            NoLink(root);
            string target = SafePath(root,Digest);
            using (var mutex = new Mutex(false, @"Local\BiinDesktop.Setup." + Digest))
            {
                try
                {
                    while (!mutex.WaitOne(220))
                    {
                        abort.ThrowIfCancellationRequested();
                        status(0,"另一个窗口正在准备柏策");
                    }
                }
                catch (AbandonedMutexException) { }
                try
                {
                    if (!Directory.Exists(target))
                    {
                        string stage = SafePath(root,".install-" + Guid.NewGuid().ToString("N"));
                        Require(!Directory.Exists(stage));
                        Directory.CreateDirectory(stage);
                        NoLink(stage);
                        try
                        {
                            Extract(stage);
                            Verify(stage,72);
                            abort.ThrowIfCancellationRequested();
                            try {Directory.Move(stage,target);}
                            catch (IOException)
                            {
                                if (!Directory.Exists(target)) throw;
                                Verify(target,72);
                            }
                        }
                        finally
                        {
                            if (Directory.Exists(stage)) Cleanup(root,stage);
                        }
                    }
                    else
                    {
                        try {Verify(target,1);}
                        catch (InvalidDataException)
                        {
                            throw new Problem("本机程序副本校验失败。请关闭柏策，将 %LOCALAPPDATA%\\BiinDesktop 中以 " +
                                Digest.Substring(0,12) + " 开头的目录移到别处，再打开此程序。");
                        }
                    }
                    abort.ThrowIfCancellationRequested();
                    NoLink(target);
                    string path = SafePath(target,Entry);
                    NoLink(path);
                    status(100,"正在打开柏策");
                    return path;
                }
                finally { mutex.ReleaseMutex(); }
            }
        }
        private void Cleanup(string root,string stage)
        {
            try
            {
                string name = Path.GetFileName(stage);
                Guid id;
                if (Path.GetDirectoryName(stage) != root || !name.StartsWith(".install-",StringComparison.Ordinal)
                    || !Guid.TryParseExact(name.Substring(9),"N",out id)) return;
                NoLink(root);
                NoLink(stage);
                // Only remove files created inside our failed deployment, never an existing version.
                ClearTree(stage,stage);
            }
            catch (Exception) { }
        }
        private void ClearTree(string stage,string path)
        {
            NoLink(path);
            foreach (var file in Directory.EnumerateFileSystemEntries(path))
            {
                Require(Path.GetFullPath(file).StartsWith(stage + "\\",StringComparison.OrdinalIgnoreCase));
                NoLink(file);
                if (Directory.Exists(file)) ClearTree(stage,file);
                else if (manifest.ContainsKey(file.Substring(stage.Length+1))) File.Delete(file);
            }
            Directory.Delete(path,false);
        }
    }
}
