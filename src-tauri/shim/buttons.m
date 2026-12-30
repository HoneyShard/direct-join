// Loaded into converted iOS clients together with pointer.m, see src/ios.rs.
//
// Mac Catalyst only knows one mouse button at a time: pressing the left one
// while the right one turns the camera never reaches Roblox. Such second buttons
// are kept from UIKit here and passed to Roblox's input view directly.

#import <CoreGraphics/CoreGraphics.h>
#import <UIKit/UIKit.h>
#import <dlfcn.h>
#import <objc/message.h>
#import <objc/runtime.h>

// AppKit is not declared for Mac Catalyst apps. These are its NSEventTypes.
enum { LeftDown = 1, LeftUp, RightDown, RightUp, MouseMoved, LeftDragged, RightDragged };

@interface InputCapture : UIView
- (BOOL)handleMouseTouch:(UITouch *)touch withEvent:(UIEvent *)event;
@end

/// The click of a second button, as Roblox would get it on an iPad.
@interface RaptorTouch : UITouch
@property(nonatomic) UITouchPhase raptorPhase;
@property(nonatomic) CGPoint position; // in the window
@end

@implementation RaptorTouch
- (UITouchPhase)phase { return self.raptorPhase; }
- (UITouchType)type { return UITouchTypeIndirectPointer; }
- (CGPoint)locationInView:(UIView *)view { return view ? [view convertPoint:self.position fromView:nil] : self.position; }
- (CGPoint)previousLocationInView:(UIView *)view { return [self locationInView:view]; }
@end

@interface RaptorEvent : UIEvent
@property(nonatomic) UIEventButtonMask raptorMask;
@end

@implementation RaptorEvent
- (UIEventType)type { return UIEventTypeTouches; }
- (UIEventButtonMask)buttonMask { return self.raptorMask; }
- (UIKeyModifierFlags)modifierFlags { return 0; }
@end

/// The click UIKit knows about, while it is held in Roblox's input view.
static UITouch *firstTouch;
static UIEventButtonMask firstButton;
static __weak InputCapture *inputView;

/// The button pressed in addition to it, 0 if there is none.
static UIEventButtonMask secondButton;
static CGPoint lastPosition;

static CFTypeRef (*copyEvent)(CFTypeRef event);
static void (*setEventType)(CFTypeRef event, uint32_t type);
static void (*setEventField)(CFTypeRef event, uint32_t field, int64_t value);

static BOOL firstHeld(void) {
    return firstTouch && firstTouch.phase != UITouchPhaseEnded && firstTouch.phase != UITouchPhaseCancelled;
}

static void sendSecond(UITouchPhase phase) {
    if (firstTouch) lastPosition = [firstTouch locationInView:nil];
    RaptorTouch *touch = [RaptorTouch new];
    touch.raptorPhase = phase;
    touch.position = lastPosition;
    RaptorEvent *event = [RaptorEvent new];
    event.raptorMask = secondButton;
    [inputView handleMouseTouch:touch withEvent:event];
}

/// The same event with another type, so that UIKit sees the movement of the button it knows.
static id withType(id event, uint32_t type) {
    CFTypeRef original = ((CFTypeRef(*)(id, SEL))objc_msgSend)(event, NSSelectorFromString(@"CGEvent"));
    CFTypeRef copy = original ? copyEvent(original) : NULL;
    if (!copy) return event;
    setEventType(copy, type);
    setEventField(copy, 3 /* button number */, type == RightDragged ? 1 : 0);
    id result = ((id(*)(id, SEL, CFTypeRef))objc_msgSend)(objc_getClass("NSEvent"), NSSelectorFromString(@"eventWithCGEvent:"), copy);
    CFRelease(copy);
    return result ?: event;
}

/// Gets mouse events before UIKit does, returns what UIKit should see instead.
static id filterEvent(id event) {
    long type = ((long (*)(id, SEL))objc_msgSend)(event, @selector(type));
    BOOL left = type == LeftDown || type == LeftUp || type == LeftDragged;
    UIEventButtonMask button = left ? UIEventButtonMaskPrimary : UIEventButtonMaskSecondary;

    switch (type) {
        case LeftDown:
        case RightDown:
            if (secondButton == button) { // its release got lost
                sendSecond(UITouchPhaseEnded);
                secondButton = 0;
            }
            if (secondButton || !inputView || !firstHeld() || firstButton == button) return event;
            secondButton = button;
            sendSecond(UITouchPhaseBegan);
            return nil;
        case LeftUp:
        case RightUp:
            if (secondButton != button) return event;
            sendSecond(UITouchPhaseEnded);
            secondButton = 0;
            return nil;
        default:
            if (!secondButton) return event;
            if (firstHeld()) return withType(event, firstButton == UIEventButtonMaskPrimary ? LeftDragged : RightDragged);
            // Only the second button is left, which UIKit knows nothing about
            return withType(event, MouseMoved);
    }
}

__attribute__((constructor)) static void install(void) {
    copyEvent = dlsym(RTLD_DEFAULT, "CGEventCreateCopy");
    setEventType = dlsym(RTLD_DEFAULT, "CGEventSetType");
    setEventField = dlsym(RTLD_DEFAULT, "CGEventSetIntegerValueField");
    Class input = objc_getClass("InputCapture");
    if (!copyEvent || !setEventType || !setEventField ||
        ![input instancesRespondToSelector:@selector(handleMouseTouch:withEvent:)]) {
        NSLog(@"[Raptor] Two mouse buttons at once are not supported for this client");
        return;
    }

    SEL sendEvent = @selector(sendEvent:);
    Method method = class_getInstanceMethod(UIWindow.class, sendEvent);
    IMP original = method_getImplementation(method);
    method_setImplementation(method, imp_implementationWithBlock(^(UIWindow *window, UIEvent *event) {
        if (event.type == UIEventTypeTouches) {
            for (UITouch *touch in event.allTouches) {
                if (touch.type != UITouchTypeIndirectPointer || touch.phase != UITouchPhaseBegan) continue;
                BOOL inGame = [touch.view isKindOfClass:input];
                firstTouch = inGame ? touch : nil;
                firstButton = event.buttonMask & UIEventButtonMaskPrimary ? UIEventButtonMaskPrimary : UIEventButtonMaskSecondary;
                if (inGame) inputView = (InputCapture *)touch.view;
            }
        }
        ((void (*)(id, SEL, id))original)(window, sendEvent, event);
        if (firstTouch && !firstHeld()) {
            lastPosition = [firstTouch locationInView:nil];
            firstTouch = nil;
        }
    }));

    // AppKit is only ready once the app has launched
    [NSNotificationCenter.defaultCenter
        addObserverForName:UIApplicationDidFinishLaunchingNotification
                    object:nil
                     queue:nil
                usingBlock:^(NSNotification *notification) {
                    unsigned long long mask = 0;
                    for (int type = LeftDown; type <= RightDragged; type++) {
                        if (type != MouseMoved) mask |= 1ull << type;
                    }
                    static id monitor;
                    if (monitor) return;
                    monitor = ((id(*)(id, SEL, unsigned long long, id))objc_msgSend)(
                        objc_getClass("NSEvent"), NSSelectorFromString(@"addLocalMonitorForEventsMatchingMask:handler:"),
                        mask, ^id(id event) { return filterEvent(event); });
                }];
}
