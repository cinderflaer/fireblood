; Minimal LLVM IR BSS & atomic primitives for libfireblood_gecko C-ABI handle registry.
; Zero C files, zero TLS, zero libc malloc imports.
target datalayout = "e-m:e-p270:32:32-p271:32:32-p272:64:64-i64:64-f80:128-n8:16:32:64-S128"
target triple = "x86_64-unknown-linux-gnu"

; 128 KiB aligned zero-initialized process-wide registry state.
@fb_rt_bss = internal global [131072 x i8] zeroinitializer, align 4096

define hidden ccc i64 @fb_rt_state_ptr() alwaysinline nounwind willreturn mustprogress {
  %p = ptrtoint ptr @fb_rt_bss to i64
  ret i64 %p
}

define hidden ccc i64 @fb_rt_load_u64(i64 %addr) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %v = load atomic i64, ptr %p acquire, align 8
  ret i64 %v
}

define hidden ccc void @fb_rt_store_u64(i64 %addr, i64 %val) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  store atomic i64 %val, ptr %p release, align 8
  ret void
}

define hidden ccc i64 @fb_rt_cas_u64(i64 %addr, i64 %expected, i64 %desired) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %r = cmpxchg ptr %p, i64 %expected, i64 %desired acq_rel acquire, align 8
  %old = extractvalue { i64, i1 } %r, 0
  ret i64 %old
}

define hidden ccc i64 @fb_rt_xadd_u64(i64 %addr, i64 %delta) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %old = atomicrmw add ptr %p, i64 %delta acq_rel, align 8
  ret i64 %old
}

define hidden ccc i32 @fb_rt_read_u32(i64 %addr) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %v = load i32, ptr %p, align 1
  ret i32 %v
}

define hidden ccc void @fb_rt_write_u32(i64 %addr, i32 %val) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  store i32 %val, ptr %p, align 1
  ret void
}

define hidden ccc i64 @fb_rt_read_u64(i64 %addr) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  %v = load i64, ptr %p, align 1
  ret i64 %v
}

define hidden ccc void @fb_rt_write_u64(i64 %addr, i64 %val) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  store i64 %val, ptr %p, align 1
  ret void
}

define hidden ccc void @fb_rt_zero_mem(i64 %addr, i64 %len) alwaysinline nounwind {
  %p = inttoptr i64 %addr to ptr
  call void @llvm.memset.p0.i64(ptr nocapture writeonly %p, i8 0, i64 %len, i1 false)
  ret void
}

define hidden ccc void @fb_rt_copy_mem(i64 %dst, i64 %src, i64 %len) alwaysinline nounwind {
  %dp = inttoptr i64 %dst to ptr
  %sp = inttoptr i64 %src to ptr
  call void @llvm.memcpy.p0.p0.i64(ptr nocapture writeonly %dp, ptr nocapture readonly %sp, i64 %len, i1 false)
  ret void
}

define hidden ccc void @fb_rt_move_mem(i64 %dst, i64 %src, i64 %len) alwaysinline nounwind {
  %dp = inttoptr i64 %dst to ptr
  %sp = inttoptr i64 %src to ptr
  call void @llvm.memmove.p0.p0.i64(ptr nocapture writeonly %dp, ptr nocapture readonly %sp, i64 %len, i1 false)
  ret void
}

declare void @llvm.memset.p0.i64(ptr nocapture writeonly, i8, i64, i1 immarg)
declare void @llvm.memcpy.p0.p0.i64(ptr nocapture writeonly, ptr nocapture readonly, i64, i1 immarg)
declare void @llvm.memmove.p0.p0.i64(ptr nocapture writeonly, ptr nocapture readonly, i64, i1 immarg)
