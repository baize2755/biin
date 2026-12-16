using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Text;

namespace BiinBuild {
    // Author the installer via Windows Installer APIs. No elevated custom actions,
    // server credentials, external cabinets or self-extracting bootstrap executables.
    sealed class Database : IDisposable {
        const string Msi = "msi.dll";
        [DllImport(Msi,CharSet=CharSet.Unicode)] static extern uint MsiOpenDatabase(string path, IntPtr mode, out uint db);
        [DllImport(Msi,CharSet=CharSet.Unicode)] static extern uint MsiDatabaseImport(uint db, string folder, string name);
        [DllImport(Msi,CharSet=CharSet.Unicode)] static extern uint MsiDatabaseOpenView(uint db, string sql, out uint view);
        [DllImport(Msi,CharSet=CharSet.Unicode)] static extern uint MsiGetSummaryInformation(uint db, string path, uint changes, out uint handle);
        [DllImport(Msi,CharSet=CharSet.Unicode)] static extern uint MsiSummaryInfoSetProperty(uint handle, uint id, uint type, int number, IntPtr time, string text);
        [DllImport(Msi)] static extern uint MsiSummaryInfoPersist(uint handle);
        [DllImport(Msi)] static extern uint MsiViewExecute(uint view, uint rec);
        [DllImport(Msi)] static extern uint MsiViewFetch(uint view, out uint rec);
        [DllImport(Msi)] static extern uint MsiCreateRecord(uint count);
        [DllImport(Msi,CharSet=CharSet.Unicode)] static extern uint MsiRecordSetString(uint rec, uint field, string value);
        [DllImport(Msi)] static extern uint MsiRecordSetInteger(uint rec, uint field, int value);
        [DllImport(Msi,CharSet=CharSet.Unicode)] static extern uint MsiRecordSetStream(uint rec, uint field, string path);
        [DllImport(Msi)] static extern uint MsiRecordReadStream(uint rec, uint field, byte[] buf, ref uint size);
        [DllImport(Msi,CharSet=CharSet.Unicode)] static extern uint MsiRecordGetString(uint rec, uint field, StringBuilder result, ref uint size);
        [DllImport(Msi)] static extern uint MsiDatabaseCommit(uint db);
        [DllImport(Msi)] static extern uint MsiCloseHandle(uint handle);
        [DllImport(Msi,CharSet=CharSet.Unicode)] static extern uint MsiVerifyPackage(string path);
        [DllImport(Msi,CharSet=CharSet.Unicode)] static extern uint MsiOpenPackageEx(string file,uint flags,out uint handle);
        [DllImport(Msi,CharSet=CharSet.Unicode)] static extern uint MsiDoAction(uint handle,string action);
        [DllImport(Msi,CharSet=CharSet.Unicode)] static extern uint MsiGetTargetPath(uint handle,string path,StringBuilder buffer,ref uint count);
        [DllImport(Msi)] static extern uint MsiSetInternalUI(uint level,IntPtr owner);
        [DllImport("ole32.dll")] static extern int CoInitialize(IntPtr reserved);
        [DllImport("ole32.dll")] static extern void CoUninitialize();
        [DllImport(Msi)] static extern uint MsiGetLastErrorRecord();

        uint db;
        readonly Dictionary<string,string> queries = new Dictionary<string,string>();
        public Database(string file, bool create) {
            Check(MsiOpenDatabase(file, new IntPtr(create ? 3 : 0),out db), "Open");
            if (create) {
                string idt = "codepage.idt";
                File.WriteAllText(idt,"\r\n\r\n936\t_ForceCodepage\r\n",Encoding.ASCII);
                Check(MsiDatabaseImport(db, Directory.GetCurrentDirectory(),idt),"Codepage");
            }
        }
        public static void VerifyPackage(string file) { Check(MsiVerifyPackage(file),"MsiVerifyPackage"); }
        // Restricted product handle, incapable of modifying machine state.
        // Validate the actual Windows Installer resolver rather than only the DB layout.
        public static void Preflight(string file,string folder) {
            if(CoInitialize(IntPtr.Zero)<0) throw new IOException("COM initialization failed");
            uint ui=MsiSetInternalUI(2,IntPtr.Zero);
            try {
                uint handle;
                Check(MsiOpenPackageEx(file,1,out handle),"Open restricted product");
                try {
                    foreach(string action in new[]{"LaunchConditions","CostInitialize","FileCost","CostFinalize"})
                        Check(MsiDoAction(handle,action),action);
                    var target=new StringBuilder(4096);
                    uint n=(uint)target.Capacity;
                    Check(MsiGetTargetPath(handle,"INSTALLDIR",target,ref n),"INSTALLDIR");
                    if(!target.ToString().TrimEnd('\\').EndsWith(@"\Programs\"+folder,StringComparison.OrdinalIgnoreCase))
                        throw new IOException("Unexpected destination");
                    Console.WriteLine("Restricted MSI launch checks, per-user target and cost calculation passed.");
                } finally { MsiCloseHandle(handle); }
            } finally { MsiSetInternalUI(ui,IntPtr.Zero); CoUninitialize(); }
        }
        public void Dispose() { if(db!=0) MsiCloseHandle(db); db=0; }
        public void Commit() { Check(MsiDatabaseCommit(db),"Commit"); }
        static string ReadString(uint row,uint field) {
            uint size=4096;
            var value=new StringBuilder((int)size);
            return MsiRecordGetString(row,field,value,ref size)==0 ? value.ToString() : "";
        }
        static void Check(uint status, string operation) {
            if (status==0) return;
            uint error=MsiGetLastErrorRecord();
            string details="";
            if(error!=0) {
                for(uint i=1;i<5;i++)details+=" "+ReadString(error,i);
                MsiCloseHandle(error);
            }
            throw new IOException(operation+" returned MSI "+status+details);
        }
        public void Summary(string caption,string packageId) {
            uint handle;
            Check(MsiGetSummaryInformation(db,null,20,out handle),"Summary");
            try {
                foreach(var e in new Dictionary<uint,string>{
                    {2,"Installation Database"},{3,caption},{4,"Biin"},{5,"Installer,MSI,Biin"},
                    {7,"x64;2052"},{9,packageId},{18,"Biin Build"}
                }) Check(MsiSummaryInfoSetProperty(handle,e.Key,30,0,IntPtr.Zero,e.Value),"Summary text");
                foreach(var e in new Dictionary<uint,int>{{1,936},{14,500},{15,10},{19,2}})
                    Check(MsiSummaryInfoSetProperty(handle,e.Key,e.Key==1 ? 2u : 3u,e.Value,IntPtr.Zero,null),"Summary number");
                Check(MsiSummaryInfoPersist(handle),"Summary commit");
            } finally { MsiCloseHandle(handle); }
        }
        public void Table(string table,string keys,params string[] fields) {
            string[] columns=fields.Select(f=>f.Split(' ')[0]).ToArray();
            string[] declaration=fields.Select(f=>"'"+f.Split(' ')[0]+"'"+f.Substring(f.IndexOf(' '))).ToArray();
            string sql="CREATE TABLE '"+table+"' ("+String.Join(",",declaration)+" PRIMARY KEY '"+keys.Replace(",","','")+"')";
            Execute(sql.Replace((char)39,(char)96));
            Define(table,columns);
        }
        void Define(string table,params string[] fields) {
            string sql="INSERT INTO '"+table+"' ('"+String.Join("','",fields)+"') VALUES ("+
                String.Join(",",Enumerable.Repeat("?",fields.Length))+")";
            queries[table]=sql.Replace((char)39,(char)96);
        }
        public void Insert(string table,params object[] values) {
            if(table=="_Streams")Define(table,"Name","Data");
            string sql=queries[table];
            if(values.Length!=sql.Count(x=>x=='?')) throw new Exception("Invalid field count: "+table);
            Execute(sql,values);
        }
        void Execute(string sql,params object[] values) {
            uint view,rec=0;
            Check(MsiDatabaseOpenView(db,sql,out view),sql);
            try {
                if(values.Length>0) {
                    rec=MsiCreateRecord((uint)values.Length);
                    for(uint i=0;i<values.Length;i++) {
                        object v=values[i];
                        if (v==null) continue;
                        if(v is int) Check(MsiRecordSetInteger(rec,i+1,(int)v),sql);
                        else if(v is FileInfo)Check(MsiRecordSetStream(rec,i+1,((FileInfo)v).FullName),sql);
                        else Check(MsiRecordSetString(rec,i+1,(string)v),sql);
                    }
                }
                Check(MsiViewExecute(view,rec),sql);
            } finally { if(rec!=0)MsiCloseHandle(rec);MsiCloseHandle(view); }
        }
        public List<string[]> Read(string sql, int width) {
            uint view,rec=0,status;
            var rows=new List<string[]>();
            Check(MsiDatabaseOpenView(db,sql,out view),sql);
            try {
                Check(MsiViewExecute(view,0),sql);
                while((status=MsiViewFetch(view,out rec))==0) {
                    try { rows.Add(Enumerable.Range(1,width).Select(i=>ReadString(rec,(uint)i)).ToArray()); }
                    finally { MsiCloseHandle(rec); }
                }
                if(status!=259) Check(status,sql);
            } finally { MsiCloseHandle(view); }
            return rows;
        }
        public void ExportCabinet(string destination) {
            uint view,rec,read;
            string sql="SELECT "+(char)96+"Data"+(char)96+" FROM "+(char)96+"_Streams"+(char)96+" WHERE "+(char)96+"Name"+(char)96+" = 'payload.cab'";
            Check(MsiDatabaseOpenView(db,sql,out view),sql);
            try {
                Check(MsiViewExecute(view,0),sql);
                Check(MsiViewFetch(view,out rec),"Read cabinet");
                try {
                    using (var output=File.Create(destination)) {
                        byte[] buf=new byte[131072];
                        do {
                            read=(uint)buf.Length;
                            Check(MsiRecordReadStream(rec,1,buf,ref read),"Embedded cabinet");
                            output.Write(buf,0,(int)read);
                        } while(read>0);
                    }
                } finally { MsiCloseHandle(rec); }
            } finally { MsiCloseHandle(view); }
        }
    }
}
