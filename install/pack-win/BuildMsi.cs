using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Security.Cryptography;

namespace BiinBuild {
    sealed class BuildMsi {
        static string kind,version,product,folder;
        static readonly SortedDictionary<string,string> paths = new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        static readonly Dictionary<string,string> dirs = new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        static readonly Dictionary<string,string> components = new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        static readonly Encoding chinese=Encoding.GetEncoding(936,EncoderFallback.ExceptionFallback,DecoderFallback.ExceptionFallback);
        static string Id(string item) {
            using(var hash=SHA256.Create()) {
                byte[] v=hash.ComputeHash(Encoding.UTF8.GetBytes("work.biin.win.v1/"+kind+"/"+item.ToLowerInvariant()));
                v[7]=(byte)((v[7]&15)|128);
                v[8]=(byte)((v[8]&63)|128);
                return new Guid(v.Take(16).ToArray()).ToString("B").ToUpperInvariant();
            }
        }
        static void Check(bool test, string reason) { if(!test) throw new InvalidDataException(reason); }
        static void Collect(string root,string dir) {
            foreach(var item in new DirectoryInfo(dir).EnumerateFileSystemInfos()) {
                if ((item.Attributes & FileAttributes.ReparsePoint)!=0) throw new IOException("No links allowed: "+item.Name);
                string rel=item.FullName.Substring(root.Length);
                Check(rel.Length<=168 && chinese.GetByteCount(item.Name)<225,"Path too long or unsupported: "+rel);
                if (item is DirectoryInfo) {
                    Check(!new[]{".git","data","backups",".ssh"}.Contains(item.Name.ToLowerInvariant()),"Refusing private directory "+rel);
                    Collect(root,item.FullName);
                } else {
                    string ext=item.Extension.ToLowerInvariant();
                    Check(!item.Name.StartsWith(".env", StringComparison.OrdinalIgnoreCase) &&
                          !new[]{".pem",".pfx",".key",".db",".sqlite",".sqlite3",".log",".flbackup",".kdbx"}.Contains(ext),"Unexpected private file: "+rel);
                    paths.Add(rel,item.FullName);
                }
            }
        }
        static string Dir(Database db,string path) {
            if (String.IsNullOrEmpty(path)) return "INSTALLDIR";
            string id;
            if (dirs.TryGetValue(path,out id)) return id;
            string parent=Dir(db,Path.GetDirectoryName(path));
            id="D"+(dirs.Count+1).ToString("D6");
            db.Insert("Directory",id,parent,id+"|"+Path.GetFileName(path));
            dirs.Add(path,id);
            return id;
        }
        static string Component(Database db,string dir) {
            string id;
            if(components.TryGetValue(dir,out id)) return id;
            string key=Id("files/"+dir);
            id="C"+(components.Count+1).ToString("D6");
            db.Insert("Component",id,key,Dir(db,dir),260,null,"R"+id);
            db.Insert("FeatureComponents","Application",id);
            db.Insert("Registry","R"+id,1,@"Software\Biin\Install\"+kind,key,version,id);
            components.Add(dir,id);
            return id;
        }
        static void Run(string tool,string args) {
            var si = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,tool),args){
                UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true
            };
            using(var p=Process.Start(si)) {
                string output=p.StandardOutput.ReadToEnd();p.WaitForExit();
                if(p.ExitCode!=0) throw new Exception(tool+" failed: "+output);
            }
        }
        static void Payload(Database db) {
            string launcherFile=null;
            int seq=0;
            Directory.CreateDirectory("parts");
            using(var ddf=new StreamWriter("files.ddf",false,Encoding.ASCII)) {
                ddf.WriteLine(@".OPTION EXPLICIT
.Set CabinetNameTemplate=payload.cab
.Set DiskDirectoryTemplate=.
.Set DiskLabelTemplate=Disk1
.Set CompressionType=MSZIP
.Set Cabinet=on
.Set Compress=on
.Set MaxDiskSize=0
.Set MaxCabinetSize=0
.Set MaxDiskFileCount=0
.Set FolderSizeThreshold=0");
                foreach(var pair in paths) {
                    string name=Path.GetFileName(pair.Key);
                    string directory=Path.GetDirectoryName(pair.Key);
                    string component=Component(db,directory);
                    string file="F"+(++seq).ToString("D6");
                    string shortExt=Path.GetExtension(name).TrimStart('.').ToUpperInvariant();
                    if (shortExt.Length>3)shortExt=shortExt.Substring(0,3);
                    string ext=shortExt.Length>0 && shortExt.All(c=>(c>='A'&&c<='Z')||(c>='0'&&c<='9')) ? "."+shortExt : "";
                    if(pair.Key=="Biin.exe")launcherFile=file;
                    File.Copy(pair.Value,@"parts\"+file);
                    db.Insert("File",file,component,file+ext+"|"+name,checked((int)new FileInfo(pair.Value).Length),null,null,512,seq);
                    ddf.WriteLine(@"parts\"+file+" "+file);
                }
            }
            Check(launcherFile!=null,"No launcher");
            Run("makecab.exe","/V0 /F files.ddf");
            Check(File.Exists("payload.cab"),"No cabinet created");
            db.Insert("_Streams","payload.cab",new FileInfo("payload.cab"));
            db.Insert("Media",1,seq,null,"#payload.cab",null,null);
            // These non-advertised links use the icon embedded in their target.
            foreach (string dir in new[]{"DesktopFolder","ProgramMenuFolder"})
                db.Insert("Shortcut","Link"+dir,dir,"B"+kind.ToUpperInvariant()+"|"+product,Component(db,""),
                          "[#"+launcherFile+"]",null,product,null,null,null,1,"INSTALLDIR",null,null,null,null);
        }
        static void State(Database db) {
            InstallTables.Create(db);
            string upgrade=Id("Upgrade");
            db.Summary(product,Guid.NewGuid().ToString("B").ToUpperInvariant());
            foreach(var entry in new Dictionary<string,string>{
                {"ProductName",product},{"ProductCode",Id("Product/"+version)},{"ProductVersion",version},{"Manufacturer","Biin"},
                {"UpgradeCode",upgrade},{"ProductLanguage","2052"},{"INSTALLLEVEL","1"},{"ARPNOMODIFY","1"},
                {"ARPPRODUCTICON","Product.ico"},{"SecureCustomProperties","BIIN_OLDER;BIIN_NEWER"}
            })db.Insert("Property",entry.Key,entry.Value);
            // Windows Installer reports compatibility values for VersionNT64 (including
            // 602 on a current Windows 11 host). Check 64-bit support, not the OS release.
            db.Insert("LaunchCondition","Installed OR (VersionNT64 AND NOT ALLUSERS)","需要 64 位 Windows。请为当前用户安装。");
            db.Insert("LaunchCondition","Installed OR NOT BIIN_NEWER","当前用户已安装较新版本。请使用更新的安装包。");
            db.Insert("Upgrade",upgrade,null,version,null,0,null,"BIIN_OLDER");
            db.Insert("Upgrade",upgrade,version,null,null,2,null,"BIIN_NEWER");
            db.Insert("Icon","Product.ico",new FileInfo("client.ico"));
            db.Insert("Directory","TARGETDIR",null,"SourceDir");
            foreach(var dir in new[]{"LocalAppDataFolder","DesktopFolder","ProgramMenuFolder"})db.Insert("Directory",dir,"TARGETDIR",".");
            db.Insert("Directory","UserPrograms","LocalAppDataFolder","Programs");
            db.Insert("Directory","INSTALLDIR","UserPrograms","B"+kind.ToUpperInvariant()+"|"+folder);
            db.Insert("Feature","Application",null,product,product,0,1,"INSTALLDIR",8);
            string description=kind=="local" ? "在这台电脑上运行工作台和数据库。主机无需云服务器，电脑离线时仍可管理本地资料。" :
                kind=="hub" ? "使用管理员提供的专用 HTTPS 地址，连接柏应中台。" :
                              "使用工作室自己的云端工作台。准备好服务器的 HTTPS 地址与账号，换电脑也能访问同一份业务资料。";
            string hint=kind=="local" ? "首次运行时按提示设置工作室名称和管理员账号。" :
                kind=="hub" ? "首次开通可粘贴一次性链接。已有账号请先连接服务器，再登录。" :
                              "首次运行时请先连接服务器，再登录账号。";
            InstallTables.Interface(db,description,hint);
            InstallTables.Sequences(db);
            Payload(db);
        }
        static string Hash(string f) {
            using(var stream=File.OpenRead(f))
            using(var hash=SHA256.Create())return BitConverter.ToString(hash.ComputeHash(stream));
        }
        static void VerifyShortcuts(Database db, string[] launcher) {
            var links=db.Read("SELECT `Directory_`,`Name`,`Component_`,`Target`,`Icon_`,`IconIndex`,`WkDir` FROM `Shortcut`",7);
            Check(links.Select(link=>link[0]).OrderBy(dir=>dir,StringComparer.Ordinal)
                       .SequenceEqual(new[]{"DesktopFolder","ProgramMenuFolder"}),"Missing desktop or Start Menu shortcut");
            string name="B"+kind.ToUpperInvariant()+"|"+product;
            string target="[#"+launcher[0]+"]";
            Check(links.All(link=>link[1]==name && link[2]==launcher[1] && link[3]==target &&
                  link[4]=="" && link[5]=="" && link[6]=="INSTALLDIR"),"Incorrect shortcut launcher or icon");
        }
        static void Verify(string msi) {
            Database.VerifyPackage(msi);
            using(var db=new Database(msi,false)) {
                var p=db.Read("SELECT * FROM "+(char)96+"Property"+(char)96,2).ToDictionary(x=>x[0],x=>x[1]);
                Check(p["ProductName"]==product && p["ProductVersion"]==version && p["ProductCode"]==Id("Product/"+version),"Property mismatch");
                Check(p["UpgradeCode"]==Id("Upgrade")&&!p.ContainsKey("ALLUSERS"),"Upgrade mismatch");
                Check(p["ARPPRODUCTICON"]=="Product.ico" && db.Read("SELECT `Name` FROM `Icon`",1)
                      .Any(icon=>icon[0]=="Product.ico"),"Missing installed-app icon");
                var rows=db.Read("SELECT * FROM "+(char)96+"File"+(char)96,8).OrderBy(x=>int.Parse(x[7])).ToArray();
                var launcher=rows.SingleOrDefault(row=>row[1]==components[""] && row[2].EndsWith("|Biin.exe",StringComparison.Ordinal));
                Check(launcher!=null,"Missing root launcher");
                VerifyShortcuts(db,launcher);
                db.ExportCabinet("verify.cab");
                Check(Hash("verify.cab")==Hash("payload.cab"),"Cabinet mismatch");
                Directory.CreateDirectory("unpack");
                Run("expand.exe","-F:* verify.cab unpack");
                Check(rows.Length==paths.Count && Directory.GetFiles("unpack").Length==paths.Count,"File count mismatch");
                int i=0;
                foreach(var pair in paths) {
                    var row=rows[i++];
                    Check(row[2].Split('|').Last()==Path.GetFileName(pair.Key),"Incorrect file name: "+pair.Key);
                    Check(row[0]=="F"+i.ToString("D6") && Hash(pair.Value)==Hash(Path.Combine("unpack",row[0])),"File mismatch: "+pair.Key);
                }
            }
            Database.Preflight(msi,folder);
            Console.WriteLine("Verified MSI package, embedded cabinet and all "+paths.Count+" files. Product "+Id("Product/"+version));
        }
        [STAThread]
        public static int Main(string[] args) {
            try {
                kind=args[0]; version=args[1]; product=args[2]; folder=args[3];
                string root=Path.GetFullPath(args[4]).TrimEnd('\\')+"\\";
                Collect(root,root);
                Check(paths.ContainsKey(@"install\product.txt") && File.ReadAllText(paths[@"install\product.txt"]).Trim()==kind,
                      "The product marker must match -Kind");
                Check(paths.ContainsKey("LICENSE-node.txt") && paths.ContainsKey(@"install\connection.cjs"),"Node license or connection module missing");
                if(kind=="local") Check(paths.ContainsKey("start.mjs") && paths.ContainsKey(@"cloud\server.mjs"),"Local server missing");
                else foreach(var asset in new[]{"connect.html","connect.css","connect.js"})
                    Check(paths.ContainsKey(@"install\"+asset),"Missing connection asset: "+asset);
                paths.Add("Biin.exe",Path.GetFullPath("Biin.exe"));
                Check(paths.ContainsKey("node.exe") && paths.ContainsKey(@"install\launch.cjs") && paths.Count<32767,"Incomplete payload");
                string msi=Path.GetFullPath("client.msi");
                using(var db=new Database(msi,true)) { State(db);db.Commit(); }
                Verify(msi);
                return 0;
            } catch(Exception e) {
                Console.Error.WriteLine(e.ToString());return 1;
            }
        }
    }
}
