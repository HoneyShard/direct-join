// Loaded into converted iOS clients, see src/ios.rs.
//
// Mac Catalyst reports an empty button mask once a mouse button is released,
// while iPadOS still reports the button that was released. Roblox ignores mouse
// events without a button, so it would never see a click end.
//
// Catalyst also keeps right clicks from views until they are released, so their
// start and movement have to be passed on to Roblox's input view.

#import <UIKit/UIKit.h>
#import <objc/runtime.h>

/// Buttons held when the current click began.
static UIEventButtonMask clickMask;
static char gestureMaskKey;

/// Set once the input view got the start or movement of a touch from the system.
static BOOL delivered;

static void hook(Class cls, SEL selector, id (^makeBlock)(IMP original)) {
    unsigned int count = 0;
    Method *methods = class_copyMethodList(cls, &count);
    for (unsigned int i = 0; i < count; i++) {
        // Only methods of the class itself, inherited ones are hooked on their owner
        if (method_getName(methods[i]) == selector) {
            IMP original = method_getImplementation(methods[i]);
            method_setImplementation(methods[i], imp_implementationWithBlock(makeBlock(original)));
        }
    }
    free(methods);
}

/// Whether the event is about a mouse click in one of the two given phases.
static BOOL hasClick(UIEvent *event, UITouchPhase a, UITouchPhase b) {
    if (event.type != UIEventTypeTouches) return NO;
    for (UITouch *touch in event.allTouches) {
        if (touch.type == UITouchTypeIndirectPointer && (touch.phase == a || touch.phase == b)) return YES;
    }
    return NO;
}

/// Passes on right clicks in the input view that the system held back.
static void deliverRightClicks(UIEvent *event, Class inputView) {
    if (!inputView || delivered || !(event.buttonMask & UIEventButtonMaskSecondary)) return;
    for (UITouch *touch in event.allTouches) {
        if (touch.type != UITouchTypeIndirectPointer || ![touch.view isKindOfClass:inputView]) continue;
        NSSet *touches = [NSSet setWithObject:touch];
        if (touch.phase == UITouchPhaseBegan) [touch.view touchesBegan:touches withEvent:event];
        if (touch.phase == UITouchPhaseMoved) [touch.view touchesMoved:touches withEvent:event];
    }
}

__attribute__((constructor)) static void install(void) {
    SEL buttonMask = @selector(buttonMask);

    id (^eventMask)(IMP) = ^id(IMP original) {
        return ^UIEventButtonMask(UIEvent *event) {
            if (hasClick(event, UITouchPhaseEnded, UITouchPhaseCancelled)) return clickMask;
            return ((UIEventButtonMask(*)(id, SEL))original)(event, buttonMask);
        };
    };
    hook(UIEvent.class, buttonMask, eventMask);
    hook(objc_getClass("UITouchesEvent"), buttonMask, eventMask);

    // Roblox's view that takes all game input
    Class inputView = objc_getClass("InputCapture");
    for (NSString *name in @[ @"touchesBegan:withEvent:", @"touchesMoved:withEvent:" ]) {
        SEL selector = NSSelectorFromString(name);
        hook(inputView, selector, ^id(IMP original) {
            return ^(UIView *view, NSSet *touches, UIEvent *event) {
                delivered = YES;
                ((void (*)(id, SEL, id, id))original)(view, selector, touches, event);
            };
        });
    }

    // Windows see every event before gesture recognizers and views do
    SEL sendEvent = @selector(sendEvent:);
    hook(UIWindow.class, sendEvent, ^id(IMP original) {
        return ^(UIWindow *window, UIEvent *event) {
            if (hasClick(event, UITouchPhaseBegan, UITouchPhaseBegan)) clickMask = event.buttonMask;
            delivered = NO;
            ((void (*)(id, SEL, id))original)(window, sendEvent, event);
            if (event.type == UIEventTypeTouches) deliverRightClicks(event, inputView);
        };
    });

    hook(UIGestureRecognizer.class, buttonMask, ^id(IMP original) {
        return ^UIEventButtonMask(UIGestureRecognizer *gesture) {
            UIEventButtonMask mask = ((UIEventButtonMask(*)(id, SEL))original)(gesture, buttonMask);
            if (mask) {
                objc_setAssociatedObject(gesture, &gestureMaskKey, @(mask), OBJC_ASSOCIATION_RETAIN_NONATOMIC);
                return mask;
            }
            // Scrolling has no touches and never had a button, it stays at 0
            if (gesture.numberOfTouches > 0) return clickMask;
            return [objc_getAssociatedObject(gesture, &gestureMaskKey) integerValue];
        };
    });
}
