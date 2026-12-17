// Native menu-bar owner for a single local Biin launch.cjs process.
#ifdef BIIN_CROSS
#import "interface.h"
#else
#import <AppKit/AppKit.h>
#import <sys/stat.h>
#import <signal.h>
#import <stdlib.h>
#endif

@interface BiinMenu : NSObject
#ifndef BIIN_CROSS
<NSApplicationDelegate>
#endif
{
    NSApplication *application;
    NSStatusItem *status;
    NSPipe *input;
    NSTask *service;
    BOOL stopping;
    NSString *title;
    NSMenuItem *heading;
}
@end

@implementation BiinMenu
- (void)notice:(NSString *)explanation {
    NSAlert *alert = [[NSAlert alloc] init];
    [alert setMessageText:title];
    [alert setInformativeText:explanation];
    [alert addButtonWithTitle:@"知道了"];
    [application activateIgnoringOtherApps:YES];
    [alert runModal];
    [alert release];
}
- (void)send:(NSString *)command {
    if (service && [service isRunning]) {
        NSFileHandle *pipe = [input fileHandleForWriting];
        [pipe writeData:[command dataUsingEncoding:NSUTF8StringEncoding] error:NULL];
    }
}
- (void)open:(id)sender { if (!stopping) [self send:@"open\n"]; }
- (void)settings:(id)sender { if (!stopping) [self send:@"settings\n"]; }
- (void)stop:(id)sender { [application terminate:sender]; }
- (void)timeout:(id)sender {
    if (stopping && [service isRunning]) [service terminate];
}
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)sender {
    if (![service isRunning]) return NSTerminateNow;
    if (!stopping) {
        stopping = YES;
        [self send:@"quit\n"];
        [[input fileHandleForWriting] closeFile];
        [self performSelector:@selector(timeout:) withObject:nil afterDelay:7.0];
    }
    return NSTerminateLater;
}
- (void)ended:(NSNotification *)note {
    if (stopping) {
        [application replyToApplicationShouldTerminate:YES];
    } else {
        if ([service terminationStatus] != 0)
            [self notice:@"服务启动失败或意外停止。请检查本机磁盘、目录权限和端口，必要时重新安装应用。用户的业务数据保留在原数据目录。"];
        [application terminate:self];
    }
}
- (void)refreshBrand:(id)sender {
    NSBundle *bundle=[NSBundle mainBundle];
    NSString *kind=[bundle objectForInfoDictionaryKey:@"BIINKind"];
    if([kind isEqualToString:@"hub"]||![kind length])return;
    NSString *profile=[[[NSHomeDirectory() stringByAppendingPathComponent:@".biin-desktop"] stringByAppendingPathComponent:kind] stringByAppendingPathComponent:@"brand-name.txt"];
    NSString *brand=[NSString stringWithContentsOfFile:profile encoding:NSUTF8StringEncoding error:NULL];
    if([brand length]&&[brand length]<=40){
        [[status button] setTitle:brand];[[status button] setToolTip:brand];[heading setTitle:brand];
    }
    [self performSelector:@selector(refreshBrand:) withObject:nil afterDelay:3.0];
}
- (BOOL)applicationShouldHandleReopen:(NSApplication *)sender hasVisibleWindows:(BOOL)visible {
    [self open:nil];
    return YES;
}
- (void)applicationDidFinishLaunching:(NSNotification *)note {
    application = [NSApplication sharedApplication];
    NSBundle *bundle = [NSBundle mainBundle];
    title = [[bundle objectForInfoDictionaryKey:@"CFBundleName"] retain];
    NSString *root = [[bundle resourcePath] stringByAppendingPathComponent:@"payload"];
    NSString *node = [[bundle bundlePath] stringByAppendingPathComponent:@"Contents/MacOS/node"];
    NSString *label = [bundle objectForInfoDictionaryKey:@"BIINMenu"];
    status = [[[NSStatusBar systemStatusBar] statusItemWithLength:NSVariableStatusItemLength] retain];
    [[status button] setTitle:label];
    [[status button] setToolTip:title];
    NSMenu *menu = [[NSMenu alloc] initWithTitle:title];
    heading=[menu addItemWithTitle:title action:NULL keyEquivalent:@""];
    [menu addItem:[NSMenuItem separatorItem]];
    [[menu addItemWithTitle:@"打开工作台" action:@selector(open:) keyEquivalent:@"o"] setTarget:self];
    if ([[bundle objectForInfoDictionaryKey:@"BIINRemote"] boolValue]) {
        [[menu addItemWithTitle:@"切换服务器…" action:@selector(settings:) keyEquivalent:@","] setTarget:self];
    }
    [menu addItem:[NSMenuItem separatorItem]];
    [[menu addItemWithTitle:@"退出" action:@selector(stop:) keyEquivalent:@"q"] setTarget:self];
    [status setMenu:menu];
    [menu release];
    [self refreshBrand:nil];

    service = [[NSTask alloc] init];
    [service setExecutableURL:[NSURL fileURLWithPath:node]];
    [service setCurrentDirectoryURL:[NSURL fileURLWithPath:root]];
    [service setArguments:[NSArray arrayWithObject:@"install/launch.cjs"]];
    input = [[NSPipe alloc] init];
    [service setStandardInput:input];
    [service setStandardOutput:[NSFileHandle fileHandleWithNullDevice]];
    [service setStandardError:[NSFileHandle fileHandleWithNullDevice]];
    [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(ended:)
        name:NSTaskDidTerminateNotification object:service];
    if (![service launchAndReturnError:NULL]) {
        [self notice:@"无法启动应用内置的运行环境，请确认 macOS 版本、安装包完整性和应用权限。"];
        [application terminate:self];
    }
}
@end

int main(void) {
    umask(0077);
    signal(SIGPIPE, SIG_IGN);
    unsetenv("NODE_OPTIONS");
    unsetenv("NODE_PATH");
    unsetenv("NODE_TLS_REJECT_UNAUTHORIZED");
    unsetenv("NODE_EXTRA_CA_CERTS");
    setenv("BIIN_TRAY", "1", 1);
    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        BiinMenu *delegate = [[BiinMenu alloc] init];
        [app setDelegate:delegate];
        [app run];
        [delegate release];
    }
    return 0;
}
