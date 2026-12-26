; Minimal LLVM IR support module for Fireblood (libbloodalloc.so).
; Zero C files, zero TLS, zero libc malloc imports, zero Blood runtime deps.
target datalayout = "e-m:e-p270:32:32-p271:32:32-p272:64:64-i64:64-f80:128-n8:16:32:64-S128"
target triple = "x86_64-unknown-linux-gnu"

@fb_state_bss = internal global [65536 x i8] zeroinitializer, align 4096

declare hidden ccc void @fb_sigusr2_handler(i32)
declare hidden ccc void @fb_atfork_prepare()
declare hidden ccc void @fb_atfork_parent()
declare hidden ccc void @fb_atfork_child()
declare extern_weak void @moz_set_max_dirty_page_modifier(i32)

declare void @llvm.memset.p0.i64(ptr nocapture writeonly, i8, i64, i1 immarg)
declare void @llvm.memmove.p0.p0.i64(ptr nocapture writeonly, ptr nocapture readonly, i64, i1 immarg)

define hidden ccc i64 @fb_state_ptr() alwaysinline nounwind willreturn mustprogress {
  %p = ptrtoint ptr @fb_state_bss to i64
  ret i64 %p
}

define hidden ccc i8 @fb_read_u8(i64 %addr) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %v = load i8, ptr %p, align 1
  ret i8 %v
}

define hidden ccc void @fb_write_u8(i64 %addr, i8 %val) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  store i8 %val, ptr %p, align 1
  ret void
}

define hidden ccc i32 @fb_read_i32(i64 %addr) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %v = load i32, ptr %p, align 4
  ret i32 %v
}

define hidden ccc void @fb_write_i32(i64 %addr, i32 %val) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  store i32 %val, ptr %p, align 4
  ret void
}

define hidden ccc i64 @fb_read_u64(i64 %addr) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %v = load i64, ptr %p, align 8
  ret i64 %v
}

define hidden ccc void @fb_write_u64(i64 %addr, i64 %val) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  store i64 %val, ptr %p, align 8
  ret void
}

define hidden ccc void @fb_zero_bytes(i64 %addr, i64 %len) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  call void @llvm.memset.p0.i64(ptr %p, i8 0, i64 %len, i1 false)
  ret void
}

define hidden ccc void @fb_copy_bytes(i64 %dst, i64 %src, i64 %len) alwaysinline nounwind {
  %pd = inttoptr i64 %dst to ptr
  %ps = inttoptr i64 %src to ptr
  call void @llvm.memmove.p0.p0.i64(ptr %pd, ptr %ps, i64 %len, i1 false)
  ret void
}

define hidden ccc i64 @fb_atomic_load_u64(i64 %addr) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %v = load atomic i64, ptr %p acquire, align 8
  ret i64 %v
}

define hidden ccc void @fb_atomic_store_u64(i64 %addr, i64 %val) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  store atomic i64 %val, ptr %p release, align 8
  ret void
}

; Returns previous value at addr; caller compares prev == expected.
define hidden ccc i64 @fb_atomic_cas_u64(i64 %addr, i64 %expected, i64 %desired) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %res = cmpxchg ptr %p, i64 %expected, i64 %desired acq_rel acquire, align 8
  %old = extractvalue { i64, i1 } %res, 0
  ret i64 %old
}

define hidden ccc i64 @fb_atomic_add_u64(i64 %addr, i64 %delta) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %old = atomicrmw add ptr %p, i64 %delta acq_rel, align 8
  ret i64 %old
}

define hidden ccc i64 @fb_atomic_sub_u64(i64 %addr, i64 %delta) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %old = atomicrmw sub ptr %p, i64 %delta acq_rel, align 8
  ret i64 %old
}

define hidden ccc i64 @fb_atomic_xchg_u64(i64 %addr, i64 %val) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %old = atomicrmw xchg ptr %p, i64 %val acq_rel, align 8
  ret i64 %old
}

define hidden ccc i32 @fb_atomic_load_u32(i64 %addr) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %v = load atomic i32, ptr %p acquire, align 4
  ret i32 %v
}

define hidden ccc void @fb_atomic_store_u32(i64 %addr, i32 %val) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  store atomic i32 %val, ptr %p release, align 4
  ret void
}

define hidden ccc i32 @fb_atomic_cas_u32(i64 %addr, i32 %expected, i32 %desired) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %res = cmpxchg ptr %p, i32 %expected, i32 %desired acq_rel acquire, align 4
  %old = extractvalue { i32, i1 } %res, 0
  ret i32 %old
}

define hidden ccc i32 @fb_atomic_add_u32(i64 %addr, i32 %delta) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %old = atomicrmw add ptr %p, i32 %delta acq_rel, align 4
  ret i32 %old
}

define hidden ccc void @fb_cpu_pause() alwaysinline nounwind {
  call void asm sideeffect "pause", ""() nounwind
  ret void
}

define hidden ccc i64 @fb_sigusr2_handler_addr() nounwind willreturn mustprogress {
  %p = ptrtoint ptr @fb_sigusr2_handler to i64
  ret i64 %p
}

define hidden ccc i64 @fb_atfork_prepare_addr() nounwind willreturn mustprogress {
  %p = ptrtoint ptr @fb_atfork_prepare to i64
  ret i64 %p
}

define hidden ccc i64 @fb_atfork_parent_addr() nounwind willreturn mustprogress {
  %p = ptrtoint ptr @fb_atfork_parent to i64
  ret i64 %p
}

define hidden ccc i64 @fb_atfork_child_addr() nounwind willreturn mustprogress {
  %p = ptrtoint ptr @fb_atfork_child to i64
  ret i64 %p
}

; Calls Waterfox's static mozjemalloc dirty-page modifier only when present (ELF weak).
; Returns 1 if invoked, 0 otherwise. Must never be called from a signal handler.
define hidden ccc i32 @fb_try_moz_dirty_modifier(i32 %mod) nounwind {
  %present = icmp ne ptr @moz_set_max_dirty_page_modifier, null
  br i1 %present, label %do_call, label %skip
do_call:
  call void @moz_set_max_dirty_page_modifier(i32 %mod)
  ret i32 1
skip:
  ret i32 0
}
