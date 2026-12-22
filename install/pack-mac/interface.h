// Narrow LP64 declarations used only on non-Apple LLVM build hosts.
// On macOS, Menu.m imports the real platform SDK instead.
#define NULL ((void*)0)
#define nil ((id)0)
#define SIGPIPE 13
#define SIG_IGN ((void(*)(int))1)
extern void (*signal(int,void(*)(int)))(int);
extern unsigned short umask(unsigned short);
extern int unsetenv(const char *);
extern int setenv(const char *,const char *,int);
#ifdef __arm64__
typedef _Bool BOOL;
#else
typedef signed char BOOL;
#endif
#define YES ((BOOL)1)
typedef unsigned long NSApplicationTerminateReply;
enum { NSTerminateNow = 1, NSTerminateLater = 2, NSUTF8StringEncoding = 4 };
#define NSVariableStatusItemLength (-1.0)
@class NSString, NSNotification, NSMenuItem, NSFileHandle;
extern NSString *NSHomeDirectory(void);
extern NSString * const NSTaskDidTerminateNotification;
__attribute__((objc_root_class))
@interface NSObject { Class isa; }
+ (id)alloc;
- (id)init;
- (id)retain;
- (void)release;
- (void)performSelector:(SEL)selector withObject:(id)obj afterDelay:(double)delay;
- (BOOL)boolValue;
@end
@interface NSString : NSObject
+ (NSString*)stringWithContentsOfFile:(NSString*)file encoding:(unsigned long)encoding error:(id*)err;
- (id)dataUsingEncoding:(unsigned long)encoding;
- (NSString*)stringByAppendingPathComponent:(NSString*)component;
- (unsigned long)length;
- (BOOL)isEqualToString:(NSString*)other;
@end
@interface NSApplication : NSObject
+ (NSApplication*)sharedApplication;
- (void)setDelegate:(id)delegate;
- (void)run;
- (void)activateIgnoringOtherApps:(BOOL)b;
- (void)terminate:(id)sender;
- (void)replyToApplicationShouldTerminate:(BOOL)flag;
@end
@interface NSAlert : NSObject
- (void)setMessageText:(NSString*)message;
- (void)setInformativeText:(NSString*)message;
- (id)addButtonWithTitle:(NSString*)title;
- (long)runModal;
@end
@interface NSMenuItem : NSObject
+ (NSMenuItem*)separatorItem;
- (void)setTarget:(id)target;
- (void)setTitle:(NSString*)title;
@end
@interface NSMenu : NSObject
- (id)initWithTitle:(NSString*)title;
- (NSMenuItem*)addItemWithTitle:(NSString*)title action:(SEL)action keyEquivalent:(NSString*)key;
- (void)addItem:(NSMenuItem*)item;
@end
@interface NSStatusItem : NSObject
- (id)button;
- (void)setTitle:(NSString*)s;
- (void)setToolTip:(NSString*)s;
- (void)setMenu:(NSMenu*)menu;
@end
@interface NSStatusBar : NSObject
+ (NSStatusBar*)systemStatusBar;
- (NSStatusItem*)statusItemWithLength:(double)length;
@end
@interface NSBundle : NSObject
+ (NSBundle*)mainBundle;
- (NSString*)bundlePath;
- (NSString*)resourcePath;
- (id)objectForInfoDictionaryKey:(NSString*)key;
@end
@interface NSURL : NSObject
+ (NSURL*)fileURLWithPath:(NSString*)path;
@end
@interface NSArray : NSObject
+ (NSArray*)arrayWithObject:(id)obj;
@end
@interface NSFileHandle : NSObject
+ (NSFileHandle*)fileHandleWithNullDevice;
- (BOOL)writeData:(id)data error:(id*)error;
- (void)closeFile;
@end
@interface NSPipe : NSObject
- (NSFileHandle*)fileHandleForWriting;
@end
@interface NSTask : NSObject
- (BOOL)isRunning;
- (void)terminate;
- (int)terminationStatus;
- (void)setExecutableURL:(NSURL*)url;
- (void)setCurrentDirectoryURL:(NSURL*)url;
- (void)setArguments:(NSArray*)args;
- (void)setStandardInput:(id)io;
- (void)setStandardOutput:(id)io;
- (void)setStandardError:(id)io;
- (BOOL)launchAndReturnError:(id*)error;
@end
@interface NSNotificationCenter : NSObject
+ (NSNotificationCenter*)defaultCenter;
- (void)addObserver:(id)observer selector:(SEL)selector name:(NSString*)name object:(id)object;
@end
