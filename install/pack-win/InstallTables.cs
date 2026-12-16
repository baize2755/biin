using System;
using System.Collections.Generic;

namespace BiinBuild {
    static class InstallTables {
        public static void Create(Database db) {
            db.Table("Property","Property","Property CHAR(72) NOT NULL","Value CHAR(0) NOT NULL LOCALIZABLE");
            db.Table("LaunchCondition","Condition","Condition CHAR(255) NOT NULL","Description CHAR(255) NOT NULL LOCALIZABLE");
            db.Table("Directory","Directory","Directory CHAR(72) NOT NULL","Directory_Parent CHAR(72)","DefaultDir CHAR(255) NOT NULL LOCALIZABLE");
            db.Table("Feature","Feature","Feature CHAR(38) NOT NULL","Feature_Parent CHAR(38)","Title CHAR(64) LOCALIZABLE",
                "Description CHAR(255) LOCALIZABLE","Display SHORT","Level SHORT NOT NULL","Directory_ CHAR(72)","Attributes SHORT NOT NULL");
            db.Table("Component","Component","Component CHAR(72) NOT NULL","ComponentId CHAR(38)","Directory_ CHAR(72) NOT NULL",
                "Attributes SHORT NOT NULL","Condition CHAR(255)","KeyPath CHAR(72)");
            db.Table("FeatureComponents","Feature_,Component_","Feature_ CHAR(38) NOT NULL","Component_ CHAR(72) NOT NULL");
            db.Table("File","File","File CHAR(72) NOT NULL","Component_ CHAR(72) NOT NULL","FileName CHAR(255) NOT NULL LOCALIZABLE",
                "FileSize LONG NOT NULL","Version CHAR(72)","Language CHAR(20)","Attributes SHORT","Sequence SHORT NOT NULL");
            db.Table("Media","DiskId","DiskId SHORT NOT NULL","LastSequence SHORT NOT NULL","DiskPrompt CHAR(64) LOCALIZABLE",
                "Cabinet CHAR(255)","VolumeLabel CHAR(32)","Source CHAR(72)");
            db.Table("Registry","Registry","Registry CHAR(72) NOT NULL","Root SHORT NOT NULL","Key CHAR(255) NOT NULL LOCALIZABLE",
                "Name CHAR(255) LOCALIZABLE","Value CHAR(0) LOCALIZABLE","Component_ CHAR(72) NOT NULL");
            db.Table("Shortcut","Shortcut","Shortcut CHAR(72) NOT NULL","Directory_ CHAR(72) NOT NULL","Name CHAR(128) NOT NULL LOCALIZABLE",
                "Component_ CHAR(72) NOT NULL","Target CHAR(72) NOT NULL","Arguments CHAR(255)","Description CHAR(255) LOCALIZABLE",
                "Hotkey SHORT","Icon_ CHAR(72)","IconIndex SHORT","ShowCmd SHORT","WkDir CHAR(72)","DisplayResourceDLL CHAR(255)",
                "DisplayResourceId SHORT","DescriptionResourceDLL CHAR(255)","DescriptionResourceId SHORT");
            db.Table("Icon","Name","Name CHAR(72) NOT NULL","Data OBJECT NOT NULL");
            db.Table("Upgrade","UpgradeCode,VersionMin,VersionMax,Language,Attributes","UpgradeCode CHAR(38) NOT NULL","VersionMin CHAR(20)",
                "VersionMax CHAR(20)","Language CHAR(255)","Attributes LONG NOT NULL","Remove CHAR(255)","ActionProperty CHAR(72) NOT NULL");
            foreach (var seq in new[]{"InstallExecuteSequence","InstallUISequence"})
                db.Table(seq,"Action","Action CHAR(72) NOT NULL","Condition CHAR(255)","Sequence SHORT");
        }
        public static void Sequences(Database db) {
            string execute = "InstallExecuteSequence", ui = "InstallUISequence";
            foreach(string seq in new []{execute,ui}) {
                db.Insert(seq,"FindRelatedProducts","NOT Installed",25);
                db.Insert(seq,"LaunchConditions",null,100);
                db.Insert(seq,"ValidateProductID",null,700);
                db.Insert(seq,"CostInitialize",null,800);
                db.Insert(seq,"FileCost",null,900);
                db.Insert(seq,"CostFinalize",null,1000);
            }
            db.Insert(ui,"Welcome","NOT Installed AND NOT RESUME AND NOT Preselected",1100);
            db.Insert(ui,"Maintenance","Installed AND NOT REMOVE AND NOT REINSTALL AND NOT RESUME",1110);
            db.Insert(ui,"Progress",null,1200);
            db.Insert(ui,"ExecuteAction",null,1300);
            db.Insert(ui,"Finish","NOT (REMOVE~=\"ALL\")", -1);
            db.Insert(ui,"Interrupted",null,-2);
            db.Insert(ui,"Failure",null,-3);

            foreach(var item in new Dictionary<string,int>{
                {"InstallValidate",1400},{"InstallInitialize",1500},{"ProcessComponents",1600},
                {"UnpublishFeatures",1800},{"RemoveRegistryValues",2600},{"RemoveShortcuts",3200},
                {"RemoveFiles",3500},{"RemoveFolders",3600},{"CreateFolders",3700},{"InstallFiles",4000},
                {"CreateShortcuts",4500},{"WriteRegistryValues",5000},{"RegisterUser",6000},
                {"RegisterProduct",6100},{"PublishFeatures",6300},{"PublishProduct",6400},{"InstallFinalize",6600}
            }) db.Insert(execute,item.Key,null,item.Value);
            db.Insert(execute,"RemoveExistingProducts","BIIN_OLDER",1510);
        }

        static void Label(Database db,string dialog,string id,int y,int h,string value) {
            db.Insert("Control",dialog,id,"Text",21,y,337,h,3,null,value,null,null);
        }
        static void Button(Database db,string dlg,string id,int x,string text,string next,string result) {
            db.Insert("Control",dlg,id,"PushButton",x,163,76,20,3,null,text,next,null);
            db.Insert("ControlEvent",dlg,id,"EndDialog",result,"1",5);
        }
        static void Modal(Database db,string name,string title,string body,string hint,string ok,bool cancel) {
            db.Insert("Dialog",name,50,50,380,198,3,"[ProductName]   /   [ProductVersion]","OK","OK",cancel?"Cancel":"OK");
            Label(db,name,"Header",19,25,"{\\Title}"+title);
            Label(db,name,"Body",58,43,body);
            Label(db,name,"Detail",108,32,hint);
            db.Insert("Control",name,"Rule","Line",20,149,340,1,3,null,null,null,null);
            Button(db,name,"OK",cancel?197:282,ok,cancel?"Cancel":"OK","Return");
            if(cancel) Button(db,name,"Cancel",282,"取消","OK","Exit");
        }
        public static void Interface(Database db,string details,string hint) {
            db.Table("TextStyle","TextStyle","TextStyle CHAR(72) NOT NULL","FaceName CHAR(32) NOT NULL","Size SHORT NOT NULL","Color LONG","StyleBits SHORT");
            db.Table("Dialog","Dialog","Dialog CHAR(72) NOT NULL","HCentering SHORT NOT NULL","VCentering SHORT NOT NULL",
                "Width SHORT NOT NULL","Height SHORT NOT NULL","Attributes LONG","Title CHAR(128) LOCALIZABLE",
                "Control_First CHAR(50) NOT NULL","Control_Default CHAR(50)","Control_Cancel CHAR(50)");
            db.Table("Control","Dialog_,Control","Dialog_ CHAR(72) NOT NULL","Control CHAR(50) NOT NULL","Type CHAR(20) NOT NULL",
                "X SHORT NOT NULL","Y SHORT NOT NULL","Width SHORT NOT NULL","Height SHORT NOT NULL","Attributes LONG",
                "Property CHAR(50)","Text CHAR(0) LOCALIZABLE","Control_Next CHAR(50)","Help CHAR(50) LOCALIZABLE");
            db.Table("ControlEvent","Dialog_,Control_,Event,Argument,Condition","Dialog_ CHAR(72) NOT NULL","Control_ CHAR(50) NOT NULL",
                "Event CHAR(50) NOT NULL","Argument CHAR(255) NOT NULL","Condition CHAR(255)","Ordering SHORT");
            db.Table("EventMapping","Dialog_,Control_,Event","Dialog_ CHAR(72) NOT NULL","Control_ CHAR(50) NOT NULL","Event CHAR(50) NOT NULL","Attribute CHAR(50) NOT NULL");
            db.Insert("TextStyle","Body","Microsoft YaHei UI",9,0x3E3021,0);
            db.Insert("TextStyle","Title","Microsoft YaHei UI",14,0x514D07,1);
            db.Insert("Property","DefaultUIFont","Body");
            Modal(db,"Welcome","安装 [ProductName]",details,
                "仅安装到当前 Windows 账户。请先通过系统托盘退出旧版。安装完成后桌面和开始菜单会出现快捷方式。","开始安装",true);
            Modal(db,"Maintenance","卸载 [ProductName]？","会移除本机的应用程序和快捷方式。工作室资料、已保存的设置及业务账套将保留。",
                "先保存编辑中的内容，再从系统托盘退出程序。","确认卸载",true);
            db.Insert("ControlEvent","Maintenance","OK","[REMOVE]","ALL","1",1);
            Modal(db,"Finish","安装完成","从桌面或开始菜单打开“[ProductName]”。"+hint,
                "关闭浏览器后应用仍在运行。右击系统托盘中的图标可以重新打开或退出。","完成",false);
            Modal(db,"Interrupted","已取消本次操作","可稍后重新运行安装包。","已有工作室资料会保留。","关闭",false);
            Modal(db,"Failure","操作未完成","请确认已从系统托盘退出应用，并检查可用空间以及应用安装权限。","若问题持续，请联系管理员核对安装包和系统版本。","关闭",false);
            db.Insert("Dialog","Progress",50,50,380,125,1,"[ProductName]   /   [ProductVersion]","Header",null,null);
            Label(db,"Progress","Header",18,28,"{\\Title}正在处理 [ProductName]");
            Label(db,"Progress","Hint",48,20,"Windows 正在更新应用文件，请稍候。");
            db.Insert("Control","Progress","ProgressBar","ProgressBar",21,83,337,11,1,null,null,null,null);
            db.Insert("EventMapping","Progress","ProgressBar","SetProgress","Progress");
        }
    }
}
