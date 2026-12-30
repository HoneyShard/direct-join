// Loaded into converted iOS clients together with pointer.m, see src/ios.rs.
//
// macOS lays iPad apps out on a larger screen and shrinks them to 77%, which
// makes everything in Roblox smaller than in its Mac version. This turns the
// shrinking off, the app is still an iPad app otherwise.

#import <Foundation/Foundation.h>
#import <dlfcn.h>
#import <objc/runtime.h>

__attribute__((constructor)) static void install(void) {
    // UIKit loads this later on its own, the scale has to be known before it is used
    dlopen("/System/Library/PrivateFrameworks/UIKitMacHelper.framework/UIKitMacHelper", RTLD_LAZY);
    Class cls = objc_getClass("UINSSceneViewController");
    for (NSString *name in @[ @"defaultUIScaleFactorForIdiom", @"defaultUIScaleFactorForWindows" ]) {
        Method method = class_getClassMethod(cls, NSSelectorFromString(name));
        char type[8] = "";
        if (method) method_getReturnType(method, type, sizeof(type));
        if (type[0] != 'd') {
            NSLog(@"[Raptor] The interface cannot be enlarged on this version of macOS");
            return;
        }
        method_setImplementation(method, imp_implementationWithBlock(^double(id self) {
            return 1;
        }));
    }
}
