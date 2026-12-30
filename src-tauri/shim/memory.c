// Loaded into converted iOS clients together with pointer.m, see src/ios.rs.
//
// iOS tells apps how much memory they may still use. macOS has no such limit
// and always answers 0, which Roblox takes as being out of memory: it drops to
// the lowest texture budget and keeps unloading distant parts of the map.

#include <mach/mach.h>
#include <stddef.h>
#include <stdint.h>
#include <sys/sysctl.h>

// Not declared for Mac Catalyst, but it exists there
extern size_t os_proc_available_memory(void);

/// What a client may use at most, about as much as on a high-end iPad.
#define MAX_LIMIT (8ull << 30)

/// Memory left for this client: up to its limit, and never more than the Mac has.
static size_t available_memory(void) {
    uint64_t total = 0;
    size_t size = sizeof(total);
    if (sysctlbyname("hw.memsize", &total, &size, NULL, 0) != 0) return 0;
    uint64_t limit = total / 2 < MAX_LIMIT ? total / 2 : MAX_LIMIT;

    task_vm_info_data_t task;
    mach_msg_type_number_t count = TASK_VM_INFO_COUNT;
    if (task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&task, &count) != KERN_SUCCESS) return 0;
    uint64_t left = task.phys_footprint < limit ? limit - task.phys_footprint : 0;

    static mach_port_t host;
    if (!host) host = mach_host_self();
    vm_statistics64_data_t vm;
    count = HOST_VM_INFO64_COUNT;
    if (host_statistics64(host, HOST_VM_INFO64, (host_info64_t)&vm, &count) != KERN_SUCCESS) return left;
    // Inactive and purgeable pages are reclaimed when something needs them
    uint64_t pages = (uint64_t)vm.free_count + vm.inactive_count + vm.purgeable_count;
    uint64_t reclaimable = pages * vm_kernel_page_size;
    return left < reclaimable ? left : reclaimable;
}

__attribute__((used, section("__DATA,__interpose"))) static struct {
    const void *replacement;
    const void *original;
} interpose = {(const void *)available_memory, (const void *)os_proc_available_memory};
