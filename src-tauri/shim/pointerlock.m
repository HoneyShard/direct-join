// Loaded into converted iOS clients together with pointer.m, see src/ios.rs.
//
// Roblox locks the mouse (shift lock, first person) by asking iPadOS to lock the
// pointer. macOS does not do that for these apps: the camera follows the raw
// mouse movement while the cursor wanders off and clicks other apps. So the
// cursor is detached from the mouse here for as long as Roblox wants it locked.

#import <CoreGraphics/CoreGraphics.h>
#import <UIKit/UIKit.h>
#import <dlfcn.h>
#import <objc/message.h>
#import <objc/runtime.h>
#import <unistd.h>

// These exist in Mac Catalyst apps, but are not declared for them
static int32_t (*associateMouse)(boolean_t connected);
static int32_t (*warpCursor)(CGPoint position);
static CFTypeRef (*createEvent)(CFTypeRef source);
static CGPoint (*eventLocation)(CFTypeRef event);
static CFArrayRef (*copyWindows)(uint32_t options, uint32_t relativeTo);

/// The view controller that last asked for the lock.
static __weak UIViewController *requester;
static BOOL locked;

/// UIKit considers apps active in the background on the Mac, AppKit does not.
static BOOL appActive(void) {
    id app = ((id(*)(id, SEL))objc_msgSend)(objc_getClass("NSApplication"), NSSelectorFromString(@"sharedApplication"));
    return ((BOOL(*)(id, SEL))objc_msgSend)(app, NSSelectorFromString(@"isActive"));
}

/// Frame of the client's window in the coordinates the cursor uses.
static CGRect windowFrame(void) {
    CGRect largest = CGRectNull;
    NSArray *windows = CFBridgingRelease(copyWindows(1 /* on screen only */, 0));
    for (NSDictionary *window in windows) {
        if ([window[@"kCGWindowOwnerPID"] intValue] != getpid() || [window[@"kCGWindowLayer"] intValue] != 0) continue;
        CGRect frame;
        if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)window[@"kCGWindowBounds"], &frame)) continue;
        if (CGRectIsNull(largest) || frame.size.width * frame.size.height > largest.size.width * largest.size.height) largest = frame;
    }
    return largest;
}

/// A cursor frozen outside of the window would still click other apps.
static void moveCursorInside(void) {
    CGRect frame = windowFrame();
    CFTypeRef event = createEvent(NULL);
    if (!event) return;
    CGPoint cursor = eventLocation(event);
    CFRelease(event);
    if (CGRectIsNull(frame) || CGRectContainsPoint(CGRectInset(frame, 8, 8), cursor)) return;
    warpCursor(CGPointMake(CGRectGetMidX(frame), CGRectGetMidY(frame)));
}

static void updateLock(void) {
    UIViewController *controller = requester;
    BOOL wanted = controller.viewIfLoaded.window && controller.prefersPointerLocked && appActive();
    if (wanted == locked) return;
    if (wanted) moveCursorInside();
    if (associateMouse(!wanted) == 0) locked = wanted;
}

static void replace(Class cls, SEL selector, id (^makeBlock)(IMP original)) {
    Method method = class_getInstanceMethod(cls, selector);
    if (!method) return;
    IMP original = method_getImplementation(method);
    method_setImplementation(method, imp_implementationWithBlock(makeBlock(original)));
}

__attribute__((constructor)) static void install(void) {
    associateMouse = dlsym(RTLD_DEFAULT, "CGAssociateMouseAndMouseCursorPosition");
    warpCursor = dlsym(RTLD_DEFAULT, "CGWarpMouseCursorPosition");
    createEvent = dlsym(RTLD_DEFAULT, "CGEventCreate");
    eventLocation = dlsym(RTLD_DEFAULT, "CGEventGetLocation");
    copyWindows = dlsym(RTLD_DEFAULT, "CGWindowListCopyWindowInfo");
    if (!associateMouse || !warpCursor || !createEvent || !eventLocation || !copyWindows) {
        NSLog(@"[Raptor] The mouse cannot be locked on this version of macOS");
        return;
    }

    // Called by Roblox whenever its wish to lock the pointer changes
    SEL needsUpdate = @selector(setNeedsUpdateOfPrefersPointerLocked);
    replace(UIViewController.class, needsUpdate, ^id(IMP original) {
        return ^(UIViewController *controller) {
            ((void (*)(id, SEL))original)(controller, needsUpdate);
            dispatch_async(dispatch_get_main_queue(), ^{
                requester = controller;
                updateLock();
            });
        };
    });

    // Never leave the cursor stuck when the game's view goes away without telling
    SEL sendEvent = @selector(sendEvent:);
    replace(UIWindow.class, sendEvent, ^id(IMP original) {
        return ^(UIWindow *window, UIEvent *event) {
            ((void (*)(id, SEL, id))original)(window, sendEvent, event);
            if (locked) updateLock();
        };
    });

    // Release the cursor when switching to another app, and take it back after
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    for (NSString *name in @[ @"NSApplicationDidBecomeActiveNotification", @"NSApplicationDidResignActiveNotification" ]) {
        [center addObserverForName:name object:nil queue:nil usingBlock:^(NSNotification *notification) {
            updateLock();
        }];
    }
}
