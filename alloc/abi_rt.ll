; Minimal LLVM IR support module for Fireblood (libbloodalloc.so).
; Zero C files, zero TLS, zero libc malloc imports, zero Blood runtime deps.
target datalayout = "e-m:e-p270:32:32-p271:32:32-p272:64:64-i64:64-f80:128-n8:16:32:64-S128"
target triple = "x86_64-unknown-linux-gnu"

@fb_state_bss = internal global [65536 x i8] zeroinitializer, align 4096
@fb_maps_path = private unnamed_addr constant [16 x i8] c"/proc/self/maps\00", align 1
@fb_pagemap_path = private unnamed_addr constant [19 x i8] c"/proc/self/pagemap\00", align 1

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

; Reads glibc x86_64 TCB self-pointer (%fs:0x10) in 1 cycle — zero syscall, zero PT_TLS.
define hidden ccc i64 @fb_tls_self() alwaysinline nounwind willreturn mustprogress {
  %p = inttoptr i64 16 to ptr addrspace(257)
  %self = load i64, ptr addrspace(257) %p, align 8
  ret i64 %self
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

; --- Async-signal-safe raw Linux x86_64 syscalls (never touch errno, TLS, or heap) ---

define internal ccc i64 @fb_raw_openat_ro(ptr %path) alwaysinline nounwind {
  %p = ptrtoint ptr %path to i64
  %ret = call i64 asm sideeffect "syscall", "={rax},{rax},{rdi},{rsi},{rdx},{r10},~{rcx},~{r11},~{memory},~{dirflag},~{fpsr},~{flags}"(i64 257, i64 -100, i64 %p, i64 0, i64 0) nounwind
  ret i64 %ret
}

define internal ccc i64 @fb_raw_read(i64 %fd, ptr %buf, i64 %len) alwaysinline nounwind {
  %bp = ptrtoint ptr %buf to i64
  %ret = call i64 asm sideeffect "syscall", "={rax},{rax},{rdi},{rsi},{rdx},~{rcx},~{r11},~{memory},~{dirflag},~{fpsr},~{flags}"(i64 0, i64 %fd, i64 %bp, i64 %len) nounwind
  ret i64 %ret
}

define internal ccc i64 @fb_raw_close(i64 %fd) alwaysinline nounwind {
  %ret = call i64 asm sideeffect "syscall", "={rax},{rax},{rdi},~{rcx},~{r11},~{memory},~{dirflag},~{fpsr},~{flags}"(i64 3, i64 %fd) nounwind
  ret i64 %ret
}

define internal ccc i64 @fb_raw_madvise(i64 %addr, i64 %len, i64 %advice) alwaysinline nounwind {
  %ret = call i64 asm sideeffect "syscall", "={rax},{rax},{rdi},{rsi},{rdx},~{rcx},~{r11},~{memory},~{dirflag},~{fpsr},~{flags}"(i64 28, i64 %addr, i64 %len, i64 %advice) nounwind
  ret i64 %ret
}

define internal ccc i64 @fb_raw_pread64(i64 %fd, ptr %buf, i64 %len, i64 %off) alwaysinline nounwind {
  %bp = ptrtoint ptr %buf to i64
  %ret = call i64 asm sideeffect "syscall", "={rax},{rax},{rdi},{rsi},{rdx},{r10},~{rcx},~{r11},~{memory},~{dirflag},~{fpsr},~{flags}"(i64 17, i64 %fd, i64 %bp, i64 %len, i64 %off) nounwind
  ret i64 %ret
}

; Scans [start, end) via /proc/self/pagemap in 64-entry (512B) chunks and calls
; madvise(MADV_PAGEOUT=21) ONLY on contiguous runs where PRESENT(63)==1 && SOFT_DIRTY(55)==0.
define internal ccc i64 @fb_advise_vma_smart(i64 %start, i64 %end, i64 %pm_fd, ptr %pm_buf) nounwind {
entry:
  br label %chunk_loop

chunk_loop:
  %va = phi i64 [ %start, %entry ], [ %va_next, %chunk_done ]
  %run_open = phi i1 [ false, %entry ], [ %run_open_after, %chunk_done ]
  %run_start = phi i64 [ 0, %entry ], [ %run_start_after, %chunk_done ]
  %advised_total = phi i64 [ 0, %entry ], [ %adv_after, %chunk_done ]
  %done_vma = icmp uge i64 %va, %end
  br i1 %done_vma, label %flush_end, label %read_chunk

read_chunk:
  %rem_bytes = sub i64 %end, %va
  %rem_pages = lshr i64 %rem_bytes, 12
  %over_64 = icmp ugt i64 %rem_pages, 64
  %npages = select i1 %over_64, i64 64, i64 %rem_pages
  %nbytes = shl i64 %npages, 3
  %vpn = lshr i64 %va, 12
  %pm_off = shl i64 %vpn, 3
  %nread = call ccc i64 @fb_raw_pread64(i64 %pm_fd, ptr %pm_buf, i64 %nbytes, i64 %pm_off)
  %read_bad = icmp slt i64 %nread, 8
  br i1 %read_bad, label %flush_end, label %entry_loop_init

entry_loop_init:
  %got_entries = lshr i64 %nread, 3
  br label %entry_loop

entry_loop:
  %idx = phi i64 [ 0, %entry_loop_init ], [ %idx_next, %entry_step ]
  %cur_open = phi i1 [ %run_open, %entry_loop_init ], [ %next_open, %entry_step ]
  %cur_start = phi i64 [ %run_start, %entry_loop_init ], [ %next_start, %entry_step ]
  %cur_adv = phi i64 [ %advised_total, %entry_loop_init ], [ %next_adv, %entry_step ]
  %idx_done = icmp uge i64 %idx, %got_entries
  br i1 %idx_done, label %chunk_done, label %check_entry

check_entry:
  %eptr = getelementptr inbounds i64, ptr %pm_buf, i64 %idx
  %ent = load i64, ptr %eptr, align 8
  %pbit = and i64 %ent, -9223372036854775808 ; bit 63 (PRESENT)
  %sdbit = and i64 %ent, 36028797018963968   ; bit 55 (SOFT_DIRTY)
  %is_present = icmp ne i64 %pbit, 0
  %is_clean = icmp eq i64 %sdbit, 0
  %is_cold = and i1 %is_present, %is_clean
  %page_off = shl i64 %idx, 12
  %page_va = add i64 %va, %page_off
  br i1 %is_cold, label %cold_page, label %hot_page

cold_page:
  %start_sel = select i1 %cur_open, i64 %cur_start, i64 %page_va
  br label %entry_step

hot_page:
  br i1 %cur_open, label %flush_run, label %hot_noop

flush_run:
  %rlen = sub i64 %page_va, %cur_start
  %frc = call ccc i64 @fb_raw_madvise(i64 %cur_start, i64 %rlen, i64 21)
  %fok = icmp eq i64 %frc, 0
  %fadd = select i1 %fok, i64 %rlen, i64 0
  %adv_flushed = add i64 %cur_adv, %fadd
  br label %entry_step

hot_noop:
  br label %entry_step

entry_step:
  %next_open = phi i1 [ true, %cold_page ], [ false, %flush_run ], [ false, %hot_noop ]
  %next_start = phi i64 [ %start_sel, %cold_page ], [ 0, %flush_run ], [ 0, %hot_noop ]
  %next_adv = phi i64 [ %cur_adv, %cold_page ], [ %adv_flushed, %flush_run ], [ %cur_adv, %hot_noop ]
  %idx_next = add i64 %idx, 1
  br label %entry_loop

chunk_done:
  %run_open_after = phi i1 [ %cur_open, %entry_loop ]
  %run_start_after = phi i64 [ %cur_start, %entry_loop ]
  %adv_after = phi i64 [ %cur_adv, %entry_loop ]
  %step_bytes = shl i64 %got_entries, 12
  %va_next = add i64 %va, %step_bytes
  br label %chunk_loop

flush_end:
  %f_open = phi i1 [ %run_open, %chunk_loop ], [ %run_open, %read_chunk ]
  %f_start = phi i64 [ %run_start, %chunk_loop ], [ %run_start, %read_chunk ]
  %f_end = phi i64 [ %end, %chunk_loop ], [ %va, %read_chunk ]
  %f_adv = phi i64 [ %advised_total, %chunk_loop ], [ %advised_total, %read_chunk ]
  br i1 %f_open, label %do_final_flush, label %done_smart

do_final_flush:
  %has_flen = icmp ugt i64 %f_end, %f_start
  br i1 %has_flen, label %call_final, label %done_smart

call_final:
  %flen = sub i64 %f_end, %f_start
  %efrc = call ccc i64 @fb_raw_madvise(i64 %f_start, i64 %flen, i64 21)
  %efok = icmp eq i64 %efrc, 0
  %efadd = select i1 %efok, i64 %flen, i64 0
  %final_total = add i64 %f_adv, %efadd
  ret i64 %final_total

done_smart:
  ret i64 %f_adv
}

define internal ccc i64 @fb_hex_val(i8 %c) alwaysinline nounwind {
  %is_dig_lo = icmp uge i8 %c, 48
  %is_dig_hi = icmp ule i8 %c, 57
  %is_dig = and i1 %is_dig_lo, %is_dig_hi
  br i1 %is_dig, label %dig, label %check_lo
dig:
  %dv = sub i8 %c, 48
  %dz = zext i8 %dv to i64
  ret i64 %dz
check_lo:
  %is_a_lo = icmp uge i8 %c, 97
  %is_f_lo = icmp ule i8 %c, 102
  %is_lo = and i1 %is_a_lo, %is_f_lo
  br i1 %is_lo, label %lo, label %check_hi
lo:
  %lv = sub i8 %c, 87
  %lz = zext i8 %lv to i64
  ret i64 %lz
check_hi:
  %is_a_hi = icmp uge i8 %c, 65
  %is_f_hi = icmp ule i8 %c, 70
  %is_hi = and i1 %is_a_hi, %is_f_hi
  br i1 %is_hi, label %hi, label %bad
hi:
  %hv = sub i8 %c, 55
  %hz = zext i8 %hv to i64
  ret i64 %hz
bad:
  ret i64 -1
}

; Returns true if pathname ends with a pure read-only data file suffix:
; ".ja", ".ttf", ".otf", ".ttc", ".pak", ".dat", ".woff2", or "locale-archive".
; Strictly excludes all ELF binaries / ".so" libraries so PT_GNU_RELRO COW pages
; are NEVER wiped by MADV_DONTNEED.
define internal ccc i1 @fb_is_safe_ro_data(ptr %line, i64 %start, i64 %len) nounwind {
entry:
  %span = sub i64 %len, %start
  %has3 = icmp uge i64 %span, 3
  br i1 %has3, label %chk_ja, label %no
chk_ja:
  %e1 = sub i64 %len, 1
  %e2 = sub i64 %len, 2
  %e3 = sub i64 %len, 3
  %pe3 = getelementptr inbounds i8, ptr %line, i64 %e3
  %pe2 = getelementptr inbounds i8, ptr %line, i64 %e2
  %pe1 = getelementptr inbounds i8, ptr %line, i64 %e1
  %c3 = load i8, ptr %pe3, align 1
  %v2 = load i8, ptr %pe2, align 1
  %v1 = load i8, ptr %pe1, align 1
  %is_ja = icmp eq i8 %c3, 46
  %is_ja2 = icmp eq i8 %v2, 106
  %is_ja3 = icmp eq i8 %v1, 97
  %ja_1 = and i1 %is_ja, %is_ja2
  %ja_ok = and i1 %ja_1, %is_ja3
  br i1 %ja_ok, label %yes, label %chk_4
chk_4:
  %has4 = icmp uge i64 %span, 4
  br i1 %has4, label %load_4, label %no
load_4:
  %e4 = sub i64 %len, 4
  %pe4 = getelementptr inbounds i8, ptr %line, i64 %e4
  %s4 = load i32, ptr %pe4, align 1
  ; Little-endian: ".ttf"=0x6674742e ".otf"=0x66746f2e ".ttc"=0x6374742e ".pak"=0x6b61702e ".dat"=0x7461642e
  %m_ttf = icmp eq i32 %s4, 1718907950
  %m_otf = icmp eq i32 %s4, 1718906670
  %m_ttc = icmp eq i32 %s4, 1668576302
  %m_pak = icmp eq i32 %s4, 1801547822
  %m_dat = icmp eq i32 %s4, 1952539694
  %m4a = or i1 %m_ttf, %m_otf
  %m4b = or i1 %m_ttc, %m_pak
  %m4c = or i1 %m4a, %m4b
  %m4 = or i1 %m4c, %m_dat
  br i1 %m4, label %yes, label %chk_woff2
chk_woff2:
  %has6 = icmp uge i64 %span, 6
  br i1 %has6, label %load_woff2, label %no
load_woff2:
  %e6 = sub i64 %len, 6
  %pe6 = getelementptr inbounds i8, ptr %line, i64 %e6
  %w_lo = load i32, ptr %pe6, align 1 ; ".wof" = 0x666f772e
  %w_hi = load i16, ptr %pe2, align 1 ; "f2"   = 0x3266
  %mw1 = icmp eq i32 %w_lo, 1718581038
  %mw2 = icmp eq i16 %w_hi, 12902
  %mw = and i1 %mw1, %mw2
  br i1 %mw, label %yes, label %chk_locale
chk_locale:
  %has14 = icmp uge i64 %span, 14
  br i1 %has14, label %load_locale, label %no
load_locale:
  %ls0 = sub i64 %len, 14
  %ls8 = sub i64 %len, 6
  %lp0 = getelementptr inbounds i8, ptr %line, i64 %ls0
  %lp8 = getelementptr inbounds i8, ptr %line, i64 %ls8
  %l0 = load i64, ptr %lp0, align 1 ; "locale-a" = 0x612d656c61636f6c
  %l8 = load i32, ptr %lp8, align 1 ; "rchi"     = 0x69686372
  %l12 = load i16, ptr %pe2, align 1 ; "ve"      = 0x6576
  %ml0 = icmp eq i64 %l0, 7002364511795769196
  %ml1 = icmp eq i32 %l8, 1768448882
  %ml2 = icmp eq i16 %l12, 25974
  %mla = and i1 %ml0, %ml1
  %ml = and i1 %mla, %ml2
  br i1 %ml, label %yes, label %no
yes:
  ret i1 true
no:
  ret i1 false
}

; Parses one complete NUL/LF-terminated /proc/self/maps line in [line, line+len).
; Advises rw-p 00:00 0 anonymous/heap/[anon:*] VMAs >= 16384 B (skipping [stack],
; [vdso], [vvar], file-backed VMAs, [rsp - 2MiB, rsp + 2MiB], fb_state_bss), and
; when advice==22 && ro_enabled!=0 also trims r--p file-backed VMAs >= 262144 B
; (excluding [vvar]/[vdso]/libbloodalloc.so) with zero-swap MADV_DONTNEED(4).
define internal ccc i64 @fb_advise_maps_line(ptr %line, i64 %len, i64 %advice, i64 %rsp_val, i64 %state_lo, i64 %state_hi, i64 %pm_fd, ptr %pm_buf, i32 %ro_enabled) nounwind {
entry:
  br label %parse_start_init
parse_start_init:
  br label %parse_start
parse_start:
  %si = phi i64 [ 0, %parse_start_init ], [ %si_next, %start_acc ]
  %start_val = phi i64 [ 0, %parse_start_init ], [ %start_next, %start_acc ]
  %s_digits = phi i64 [ 0, %parse_start_init ], [ %sd_next, %start_acc ]
  %s_oob = icmp uge i64 %si, %len
  br i1 %s_oob, label %skip, label %s_load
s_load:
  %sp = getelementptr inbounds i8, ptr %line, i64 %si
  %sc = load i8, ptr %sp, align 1
  %s_dash = icmp eq i8 %sc, 45
  br i1 %s_dash, label %start_done, label %s_hex
s_hex:
  %sv = call ccc i64 @fb_hex_val(i8 %sc)
  %sv_bad = icmp slt i64 %sv, 0
  br i1 %sv_bad, label %skip, label %start_acc
start_acc:
  %s_sh = shl i64 %start_val, 4
  %start_next = or i64 %s_sh, %sv
  %si_next = add i64 %si, 1
  %sd_next = add i64 %s_digits, 1
  br label %parse_start

start_done:
  %s_empty = icmp eq i64 %s_digits, 0
  br i1 %s_empty, label %skip, label %parse_end_init
parse_end_init:
  %ei0 = add i64 %si, 1
  br label %parse_end
parse_end:
  %ei = phi i64 [ %ei0, %parse_end_init ], [ %ei_next, %end_acc ]
  %end_val = phi i64 [ 0, %parse_end_init ], [ %end_next, %end_acc ]
  %e_digits = phi i64 [ 0, %parse_end_init ], [ %ed_next, %end_acc ]
  %e_oob = icmp uge i64 %ei, %len
  br i1 %e_oob, label %skip, label %e_load
e_load:
  %ep = getelementptr inbounds i8, ptr %line, i64 %ei
  %ec = load i8, ptr %ep, align 1
  %e_sp = icmp eq i8 %ec, 32
  br i1 %e_sp, label %end_done, label %e_hex
e_hex:
  %ev = call ccc i64 @fb_hex_val(i8 %ec)
  %ev_bad = icmp slt i64 %ev, 0
  br i1 %ev_bad, label %skip, label %end_acc
end_acc:
  %e_sh = shl i64 %end_val, 4
  %end_next = or i64 %e_sh, %ev
  %ei_next = add i64 %ei, 1
  %ed_next = add i64 %e_digits, 1
  br label %parse_end

end_done:
  %e_empty = icmp eq i64 %e_digits, 0
  br i1 %e_empty, label %skip, label %check_perms
check_perms:
  %p0 = add i64 %ei, 1
  %p_end = add i64 %p0, 5
  %p_oob = icmp ugt i64 %p_end, %len
  br i1 %p_oob, label %skip, label %perms_load
perms_load:
  %pp0 = getelementptr inbounds i8, ptr %line, i64 %p0
  %pr = load i8, ptr %pp0, align 1
  %p1 = add i64 %p0, 1
  %pp1 = getelementptr inbounds i8, ptr %line, i64 %p1
  %pw = load i8, ptr %pp1, align 1
  %p2 = add i64 %p0, 2
  %pp2 = getelementptr inbounds i8, ptr %line, i64 %p2
  %px = load i8, ptr %pp2, align 1
  %p3 = add i64 %p0, 3
  %pp3 = getelementptr inbounds i8, ptr %line, i64 %p3
  %ps = load i8, ptr %pp3, align 1
  %p4 = add i64 %p0, 4
  %pp4 = getelementptr inbounds i8, ptr %line, i64 %p4
  %pspc = load i8, ptr %pp4, align 1
  %ok_r = icmp eq i8 %pr, 114
  %ok_w = icmp eq i8 %pw, 119
  %ok_x = icmp eq i8 %px, 45
  %ok_p = icmp eq i8 %ps, 112
  %ok_sp = icmp eq i8 %pspc, 32
  %ok_1 = and i1 %ok_r, %ok_w
  %ok_2 = and i1 %ok_x, %ok_p
  %ok_3 = and i1 %ok_1, %ok_2
  %ok_perms = and i1 %ok_3, %ok_sp
  br i1 %ok_perms, label %skip_offset_init, label %check_ro_perms

check_ro_perms:
  %is_smart_ro = icmp eq i64 %advice, 22
  %ro_on = icmp ne i32 %ro_enabled, 0
  %allow_ro = and i1 %is_smart_ro, %ro_on
  br i1 %allow_ro, label %ro_match, label %skip

ro_match:
  %ro_w = icmp eq i8 %pw, 45 ; '-'
  %ro_1 = and i1 %ok_r, %ro_w
  %ro_2 = and i1 %ok_x, %ok_p
  %ro_3 = and i1 %ro_1, %ro_2
  %ok_ro = and i1 %ro_3, %ok_sp
  br i1 %ok_ro, label %ro_skip_offset_init, label %skip

ro_skip_offset_init:
  %roi0 = add i64 %p0, 5
  br label %ro_skip_offset
ro_skip_offset:
  %roi = phi i64 [ %roi0, %ro_skip_offset_init ], [ %roi_next, %ro_skip_offset_step ]
  %ro_o_oob = icmp uge i64 %roi, %len
  br i1 %ro_o_oob, label %skip, label %ro_skip_offset_load
ro_skip_offset_load:
  %rop = getelementptr inbounds i8, ptr %line, i64 %roi
  %roc = load i8, ptr %rop, align 1
  %ro_o_sp = icmp eq i8 %roc, 32
  br i1 %ro_o_sp, label %ro_check_dev, label %ro_skip_offset_step
ro_skip_offset_step:
  %roi_next = add i64 %roi, 1
  br label %ro_skip_offset

ro_check_dev:
  ; Require dev != "00:00" (file-backed mapping)
  %rd0 = add i64 %roi, 1
  %rd_end = add i64 %rd0, 6
  %rd_oob = icmp ugt i64 %rd_end, %len
  br i1 %rd_oob, label %skip, label %ro_dev_load
ro_dev_load:
  %rdp0 = getelementptr inbounds i8, ptr %line, i64 %rd0
  %rdc0 = load i8, ptr %rdp0, align 1
  %rdp1 = getelementptr inbounds i8, ptr %rdp0, i64 1
  %rdc1 = load i8, ptr %rdp1, align 1
  %rdp2 = getelementptr inbounds i8, ptr %rdp0, i64 2
  %rdc2 = load i8, ptr %rdp2, align 1
  %rdp3 = getelementptr inbounds i8, ptr %rdp0, i64 3
  %rdc3 = load i8, ptr %rdp3, align 1
  %rdp4 = getelementptr inbounds i8, ptr %rdp0, i64 4
  %rdc4 = load i8, ptr %rdp4, align 1
  %rz0 = icmp eq i8 %rdc0, 48
  %rz1 = icmp eq i8 %rdc1, 48
  %rz2 = icmp eq i8 %rdc2, 58
  %rz3 = icmp eq i8 %rdc3, 48
  %rz4 = icmp eq i8 %rdc4, 48
  %rza = and i1 %rz0, %rz1
  %rzb = and i1 %rz2, %rz3
  %rzc = and i1 %rza, %rzb
  %is_zero_dev = and i1 %rzc, %rz4
  br i1 %is_zero_dev, label %skip, label %ro_skip_dev_init

ro_skip_dev_init:
  %rdev_i0 = add i64 %rd0, 5
  br label %ro_skip_dev
ro_skip_dev:
  %rdev_i = phi i64 [ %rdev_i0, %ro_skip_dev_init ], [ %rdev_next, %ro_skip_dev_step ]
  %rdev_oob = icmp uge i64 %rdev_i, %len
  br i1 %rdev_oob, label %skip, label %ro_skip_dev_load
ro_skip_dev_load:
  %rdev_p = getelementptr inbounds i8, ptr %line, i64 %rdev_i
  %rdev_c = load i8, ptr %rdev_p, align 1
  %rdev_sp = icmp eq i8 %rdev_c, 32
  br i1 %rdev_sp, label %ro_skip_inode_init, label %ro_skip_dev_step
ro_skip_dev_step:
  %rdev_next = add i64 %rdev_i, 1
  br label %ro_skip_dev

ro_skip_inode_init:
  %rin_i0 = add i64 %rdev_i, 1
  br label %ro_skip_inode
ro_skip_inode:
  %rin_i = phi i64 [ %rin_i0, %ro_skip_inode_init ], [ %rin_next, %ro_skip_inode_step ]
  %rin_oob = icmp uge i64 %rin_i, %len
  br i1 %rin_oob, label %skip, label %ro_skip_inode_load
ro_skip_inode_load:
  %rin_p = getelementptr inbounds i8, ptr %line, i64 %rin_i
  %rin_c = load i8, ptr %rin_p, align 1
  %rin_sp = icmp eq i8 %rin_c, 32
  %rin_tab = icmp eq i8 %rin_c, 9
  %rin_ws = or i1 %rin_sp, %rin_tab
  br i1 %rin_ws, label %ro_skip_ws_init, label %ro_skip_inode_step
ro_skip_inode_step:
  %rin_next = add i64 %rin_i, 1
  br label %ro_skip_inode

ro_skip_ws_init:
  br label %ro_skip_ws
ro_skip_ws:
  %rwi = phi i64 [ %rin_i, %ro_skip_ws_init ], [ %rwi_next, %ro_skip_ws_step ]
  %rwi_oob = icmp uge i64 %rwi, %len
  br i1 %rwi_oob, label %skip, label %ro_skip_ws_load
ro_skip_ws_load:
  %rwp = getelementptr inbounds i8, ptr %line, i64 %rwi
  %rwc = load i8, ptr %rwp, align 1
  %rw_sp = icmp eq i8 %rwc, 32
  %rw_tab = icmp eq i8 %rwc, 9
  %rw_ws = or i1 %rw_sp, %rw_tab
  br i1 %rw_ws, label %ro_skip_ws_step, label %ro_check_path
ro_skip_ws_step:
  %rwi_next = add i64 %rwi, 1
  br label %ro_skip_ws

ro_check_path:
  ; Require pathname starts with '/' (skips [vvar], [vdso], [vsyscall], empty).
  %is_slash = icmp eq i8 %rwc, 47
  br i1 %is_slash, label %ro_check_self, label %skip
ro_check_self:
  %is_safe = call ccc i1 @fb_is_safe_ro_data(ptr %line, i64 %rwi, i64 %len)
  br i1 %is_safe, label %ro_check_len, label %skip
ro_check_len:
  %ro_ord = icmp ugt i64 %end_val, %start_val
  br i1 %ro_ord, label %ro_check_align, label %skip
ro_check_align:
  %ro_vlen = sub i64 %end_val, %start_val
  %ro_big = icmp uge i64 %ro_vlen, 262144
  %ro_sa = and i64 %start_val, 4095
  %ro_ea = and i64 %end_val, 4095
  %ro_s0 = icmp eq i64 %ro_sa, 0
  %ro_e0 = icmp eq i64 %ro_ea, 0
  %ro_al = and i1 %ro_s0, %ro_e0
  %ro_ok = and i1 %ro_big, %ro_al
  br i1 %ro_ok, label %ro_do_dontneed, label %skip
ro_do_dontneed:
  %ro_rc = call ccc i64 @fb_raw_madvise(i64 %start_val, i64 %ro_vlen, i64 4)
  %ro_dn_ok = icmp eq i64 %ro_rc, 0
  br i1 %ro_dn_ok, label %ro_done_ok, label %skip
ro_done_ok:
  ret i64 %ro_vlen

skip_offset_init:
  %oi0 = add i64 %p0, 5
  br label %skip_offset
skip_offset:
  %oi = phi i64 [ %oi0, %skip_offset_init ], [ %oi_next, %skip_offset_step ]
  %o_oob = icmp uge i64 %oi, %len
  br i1 %o_oob, label %skip, label %skip_offset_load
skip_offset_load:
  %op = getelementptr inbounds i8, ptr %line, i64 %oi
  %oc = load i8, ptr %op, align 1
  %o_sp = icmp eq i8 %oc, 32
  br i1 %o_sp, label %check_dev, label %skip_offset_step
skip_offset_step:
  %oi_next = add i64 %oi, 1
  br label %skip_offset

check_dev:
  %d0 = add i64 %oi, 1
  %d_end = add i64 %d0, 7
  %d_oob = icmp ugt i64 %d_end, %len
  br i1 %d_oob, label %skip, label %dev_load
dev_load:
  ; Require "00:00 0" followed by EOL, space, or tab.
  %dp0 = getelementptr inbounds i8, ptr %line, i64 %d0
  %dc0 = load i8, ptr %dp0, align 1
  %d1 = add i64 %d0, 1
  %dp1 = getelementptr inbounds i8, ptr %line, i64 %d1
  %dc1 = load i8, ptr %dp1, align 1
  %d2 = add i64 %d0, 2
  %dp2 = getelementptr inbounds i8, ptr %line, i64 %d2
  %dc2 = load i8, ptr %dp2, align 1
  %d3 = add i64 %d0, 3
  %dp3 = getelementptr inbounds i8, ptr %line, i64 %d3
  %dc3 = load i8, ptr %dp3, align 1
  %d4 = add i64 %d0, 4
  %dp4 = getelementptr inbounds i8, ptr %line, i64 %d4
  %dc4 = load i8, ptr %dp4, align 1
  %d5 = add i64 %d0, 5
  %dp5 = getelementptr inbounds i8, ptr %line, i64 %d5
  %dc5 = load i8, ptr %dp5, align 1
  %d6 = add i64 %d0, 6
  %dp6 = getelementptr inbounds i8, ptr %line, i64 %d6
  %dc6 = load i8, ptr %dp6, align 1
  %zd0 = icmp eq i8 %dc0, 48
  %zd1 = icmp eq i8 %dc1, 48
  %zd2 = icmp eq i8 %dc2, 58
  %zd3 = icmp eq i8 %dc3, 48
  %zd4 = icmp eq i8 %dc4, 48
  %zd5 = icmp eq i8 %dc5, 32
  %zd6 = icmp eq i8 %dc6, 48
  %za = and i1 %zd0, %zd1
  %zb = and i1 %zd2, %zd3
  %zc = and i1 %zd4, %zd5
  %zd = and i1 %za, %zb
  %ze = and i1 %zc, %zd6
  %ok_dev = and i1 %zd, %ze
  br i1 %ok_dev, label %dev_tail_check, label %skip

dev_tail_check:
  %t0 = add i64 %d0, 7
  %t_eol = icmp eq i64 %t0, %len
  br i1 %t_eol, label %check_bounds, label %dev_tail_load
dev_tail_load:
  %tp = getelementptr inbounds i8, ptr %line, i64 %t0
  %tc = load i8, ptr %tp, align 1
  %t_sp = icmp eq i8 %tc, 32
  %t_tab = icmp eq i8 %tc, 9
  %t_ws = or i1 %t_sp, %t_tab
  br i1 %t_ws, label %skip_ws_init, label %skip

skip_ws_init:
  br label %skip_ws
skip_ws:
  %wi = phi i64 [ %t0, %skip_ws_init ], [ %wi_next, %skip_ws_step ]
  %w_eol = icmp uge i64 %wi, %len
  br i1 %w_eol, label %check_bounds, label %skip_ws_load
skip_ws_load:
  %wp = getelementptr inbounds i8, ptr %line, i64 %wi
  %wc = load i8, ptr %wp, align 1
  %w_sp = icmp eq i8 %wc, 32
  %w_tab = icmp eq i8 %wc, 9
  %w_ws = or i1 %w_sp, %w_tab
  br i1 %w_ws, label %skip_ws_step, label %check_name
skip_ws_step:
  %wi_next = add i64 %wi, 1
  br label %skip_ws

check_name:
  ; Accept only empty, "[heap]", or "[anon:*]". Reject [stack], [vdso], [vvar], files.
  %is_br = icmp eq i8 %wc, 91
  br i1 %is_br, label %check_bracket_len, label %skip
check_bracket_len:
  %rem = sub i64 %len, %wi
  %has_6 = icmp uge i64 %rem, 6
  br i1 %has_6, label %check_heap_or_anon, label %skip
check_heap_or_anon:
  %n1p = getelementptr inbounds i8, ptr %line, i64 %wi
  %n1 = getelementptr inbounds i8, ptr %n1p, i64 1
  %c1 = load i8, ptr %n1, align 1
  %n2 = getelementptr inbounds i8, ptr %n1p, i64 2
  %c2 = load i8, ptr %n2, align 1
  %n3 = getelementptr inbounds i8, ptr %n1p, i64 3
  %c3 = load i8, ptr %n3, align 1
  %n4 = getelementptr inbounds i8, ptr %n1p, i64 4
  %c4 = load i8, ptr %n4, align 1
  %n5 = getelementptr inbounds i8, ptr %n1p, i64 5
  %c5 = load i8, ptr %n5, align 1
  ; "[heap]"
  %h1 = icmp eq i8 %c1, 104
  %h2 = icmp eq i8 %c2, 101
  %h3 = icmp eq i8 %c3, 97
  %h4 = icmp eq i8 %c4, 112
  %h5 = icmp eq i8 %c5, 93
  %ha = and i1 %h1, %h2
  %hb = and i1 %h3, %h4
  %hc = and i1 %ha, %hb
  %is_heap = and i1 %hc, %h5
  br i1 %is_heap, label %check_bounds, label %check_anon
check_anon:
  ; "[anon:"
  %a1 = icmp eq i8 %c1, 97
  %a2 = icmp eq i8 %c2, 110
  %a3 = icmp eq i8 %c3, 111
  %a4 = icmp eq i8 %c4, 110
  %a5 = icmp eq i8 %c5, 58
  %aa = and i1 %a1, %a2
  %ab = and i1 %a3, %a4
  %ac = and i1 %aa, %ab
  %is_anon = and i1 %ac, %a5
  br i1 %is_anon, label %check_bounds, label %skip

check_bounds:
  %valid_ord = icmp ugt i64 %end_val, %start_val
  br i1 %valid_ord, label %check_align_len, label %skip
check_align_len:
  %vlen = sub i64 %end_val, %start_val
  %big = icmp uge i64 %vlen, 16384
  %s_al = and i64 %start_val, 4095
  %e_al = and i64 %end_val, 4095
  %s_ok = icmp eq i64 %s_al, 0
  %e_ok = icmp eq i64 %e_al, 0
  %al_ok = and i1 %s_ok, %e_ok
  %sz_ok = and i1 %big, %al_ok
  br i1 %sz_ok, label %check_guards, label %skip

check_guards:
  ; Guard 1: current stack range [rsp - 2MiB, rsp + 2MiB] (clamped against wrap)
  %rsp_under = icmp ult i64 %rsp_val, 2097152
  %rsp_lo = select i1 %rsp_under, i64 0, i64 %rsp_val
  %rsp_lo2 = sub i64 %rsp_lo, 2097152
  %rsp_lo_eff = select i1 %rsp_under, i64 0, i64 %rsp_lo2
  %rsp_hi = add i64 %rsp_val, 2097152
  %ov_stk_a = icmp ult i64 %start_val, %rsp_hi
  %ov_stk_b = icmp ugt i64 %end_val, %rsp_lo_eff
  %ov_stk = and i1 %ov_stk_a, %ov_stk_b
  br i1 %ov_stk, label %skip, label %check_state_guard
check_state_guard:
  ; Guard 2: Fireblood .bss state block [state_lo, state_hi)
  %ov_st_a = icmp ult i64 %start_val, %state_hi
  %ov_st_b = icmp ugt i64 %end_val, %state_lo
  %ov_st = and i1 %ov_st_a, %ov_st_b
  br i1 %ov_st, label %skip, label %do_madvise

do_madvise:
  %is_smart = icmp eq i64 %advice, 22
  br i1 %is_smart, label %do_smart_mode, label %do_direct_madvise

do_smart_mode:
  %has_pm = icmp sge i64 %pm_fd, 0
  br i1 %has_pm, label %do_pagemap_scan, label %do_fallback_large

do_pagemap_scan:
  %sbytes = call ccc i64 @fb_advise_vma_smart(i64 %start_val, i64 %end_val, i64 %pm_fd, ptr %pm_buf)
  ret i64 %sbytes

do_fallback_large:
  %is_large = icmp uge i64 %vlen, 262144
  br i1 %is_large, label %do_fb_pageout, label %skip

do_fb_pageout:
  %fbrc = call ccc i64 @fb_raw_madvise(i64 %start_val, i64 %vlen, i64 21)
  %fbok = icmp eq i64 %fbrc, 0
  br i1 %fbok, label %done_ok, label %skip

do_direct_madvise:
  %mrc = call ccc i64 @fb_raw_madvise(i64 %start_val, i64 %vlen, i64 %advice)
  %mok = icmp eq i64 %mrc, 0
  br i1 %mok, label %done_ok, label %skip
done_ok:
  ret i64 %vlen
skip:
  ret i64 0
}

; Async-signal-safe self-madvise triggered from SIGUSR2 / signal 62 handler.
; Uses strictly <= 1 KiB stack buffers (512B maps + 512B pagemap) + raw syscalls.
; advice: 20=MADV_COLD, 21=MADV_PAGEOUT, 22=smart-pageout (cold pagemap runs only).
; Returns total bytes advised.
define hidden ccc i64 @fb_sigusr2_self_advise(i32 %advice) nounwind {
entry:
  %is_cold = icmp eq i32 %advice, 20
  %is_pageout = icmp eq i32 %advice, 21
  %is_smart = icmp eq i32 %advice, 22
  %valid_1 = or i1 %is_cold, %is_pageout
  %valid_adv = or i1 %valid_1, %is_smart
  br i1 %valid_adv, label %open_maps, label %ret_zero

open_maps:
  %buf = alloca [512 x i8], align 16
  %pm_buf = alloca [512 x i8], align 16
  %rsp_val = ptrtoint ptr %buf to i64
  %state_lo = ptrtoint ptr @fb_state_bss to i64
  %state_hi = add i64 %state_lo, 65536
  %adv64 = zext i32 %advice to i64
  %fd = call ccc i64 @fb_raw_openat_ro(ptr @fb_maps_path)
  %fd_bad = icmp slt i64 %fd, 0
  br i1 %fd_bad, label %ret_zero, label %maybe_open_pagemap

maybe_open_pagemap:
  br i1 %is_smart, label %open_pagemap, label %read_loop_entry

open_pagemap:
  %pm_open = call ccc i64 @fb_raw_openat_ro(ptr @fb_pagemap_path)
  br label %read_loop_entry

read_loop_entry:
  %pm_fd = phi i64 [ -1, %maybe_open_pagemap ], [ %pm_open, %open_pagemap ]
  %ro_ptr = getelementptr inbounds i8, ptr @fb_state_bss, i64 144
  %ro_enabled = load atomic i32, ptr %ro_ptr acquire, align 4
  br label %read_loop

read_loop:
  %carry = phi i64 [ 0, %read_loop_entry ], [ %next_carry, %after_scan ]
  %skip_line = phi i1 [ false, %read_loop_entry ], [ %next_skip, %after_scan ]
  %total_bytes = phi i64 [ 0, %read_loop_entry ], [ %scan_bytes, %after_scan ]
  %space = sub i64 512, %carry
  %read_ptr = getelementptr inbounds i8, ptr %buf, i64 %carry
  %nread = call ccc i64 @fb_raw_read(i64 %fd, ptr %read_ptr, i64 %space)
  %eof = icmp sle i64 %nread, 0
  br i1 %eof, label %close_done, label %scan_init

scan_init:
  %buf_len = add i64 %carry, %nread
  br label %scan_loop

scan_loop:
  %pos = phi i64 [ 0, %scan_init ], [ %pos_next, %scan_step ]
  %line_start = phi i64 [ 0, %scan_init ], [ %ls_next, %scan_step ]
  %in_skip = phi i1 [ %skip_line, %scan_init ], [ %skip_next, %scan_step ]
  %acc_bytes = phi i64 [ %total_bytes, %scan_init ], [ %acc_next, %scan_step ]
  %at_end = icmp uge i64 %pos, %buf_len
  br i1 %at_end, label %scan_done, label %scan_char

scan_char:
  %cp = getelementptr inbounds i8, ptr %buf, i64 %pos
  %ch = load i8, ptr %cp, align 1
  %is_nl = icmp eq i8 %ch, 10
  br i1 %is_nl, label %handle_nl, label %scan_cont

handle_nl:
  br i1 %in_skip, label %nl_after_skip, label %nl_process

nl_after_skip:
  %pos_after_skip = add i64 %pos, 1
  br label %scan_step

nl_process:
  %lptr = getelementptr inbounds i8, ptr %buf, i64 %line_start
  %llen = sub i64 %pos, %line_start
  %advised = call ccc i64 @fb_advise_maps_line(ptr %lptr, i64 %llen, i64 %adv64, i64 %rsp_val, i64 %state_lo, i64 %state_hi, i64 %pm_fd, ptr %pm_buf, i32 %ro_enabled)
  %acc_adv = add i64 %acc_bytes, %advised
  %pos_after_proc = add i64 %pos, 1
  br label %scan_step

scan_cont:
  %pos_inc = add i64 %pos, 1
  br label %scan_step

scan_step:
  %pos_next = phi i64 [ %pos_after_skip, %nl_after_skip ], [ %pos_after_proc, %nl_process ], [ %pos_inc, %scan_cont ]
  %ls_next = phi i64 [ %pos_after_skip, %nl_after_skip ], [ %pos_after_proc, %nl_process ], [ %line_start, %scan_cont ]
  %skip_next = phi i1 [ false, %nl_after_skip ], [ false, %nl_process ], [ %in_skip, %scan_cont ]
  %acc_next = phi i64 [ %acc_bytes, %nl_after_skip ], [ %acc_adv, %nl_process ], [ %acc_bytes, %scan_cont ]
  br label %scan_loop

scan_done:
  %rem = sub i64 %buf_len, %line_start
  %too_long = icmp uge i64 %rem, 512
  %should_skip = or i1 %in_skip, %too_long
  br i1 %should_skip, label %drop_tail, label %move_tail

drop_tail:
  br label %after_scan

move_tail:
  %has_rem = icmp ugt i64 %rem, 0
  br i1 %has_rem, label %do_move, label %after_scan
do_move:
  %src_tail = getelementptr inbounds i8, ptr %buf, i64 %line_start
  call void @llvm.memmove.p0.p0.i64(ptr %buf, ptr %src_tail, i64 %rem, i1 false)
  br label %after_scan

after_scan:
  %next_carry = phi i64 [ 0, %drop_tail ], [ 0, %move_tail ], [ %rem, %do_move ]
  %next_skip = phi i1 [ %too_long, %drop_tail ], [ false, %move_tail ], [ false, %do_move ]
  %scan_bytes = phi i64 [ %acc_bytes, %drop_tail ], [ %acc_bytes, %move_tail ], [ %acc_bytes, %do_move ]
  br label %read_loop

close_done:
  %pm_open_close = icmp sge i64 %pm_fd, 0
  br i1 %pm_open_close, label %close_pm, label %close_maps

close_pm:
  %unused_pm_cls = call ccc i64 @fb_raw_close(i64 %pm_fd)
  br label %close_maps

close_maps:
  %unused_cls = call ccc i64 @fb_raw_close(i64 %fd)
  ret i64 %total_bytes

ret_zero:
  ret i64 0
}
