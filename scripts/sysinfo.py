#!/usr/bin/env python3
"""Print local machine hardware, OS, memory, disk, network, and runtime info."""

import argparse
import json
import os
import platform
import pwd
import re
import shutil
import socket
import subprocess
import sys
import unicodedata
from pathlib import Path

PSEUDO_FS_TYPES = {
    "proc",
    "sysfs",
    "devpts",
    "tmpfs",
    "devtmpfs",
    "cgroup",
    "cgroup2",
    "mqueue",
    "hugetlbfs",
    "debugfs",
    "tracefs",
    "securityfs",
    "pstore",
    "autofs",
    "fusectl",
    "configfs",
    "efivarfs",
    "squashfs",
    "nsfs",
    "ramfs",
    "rpc_pipefs",
    "binfmt_misc",
    "bpf",
}

PRIORITY_MOUNTPOINTS = {"/home", "/workspaces", "/tmp", "/data"}


def human_bytes(num_bytes: int | float) -> str:
    """Format byte counts into human-readable binary units."""
    value = float(max(0, num_bytes))
    units = ("B", "KiB", "MiB", "GiB", "TiB", "PiB")
    for unit in units[:-1]:
        if value < 1024.0:
            return f"{int(value)} {unit}" if unit == "B" else f"{value:.1f} {unit}"
        value /= 1024.0
    return f"{value:.1f} {units[-1]}"


def display_width(text: str) -> int:
    """Return terminal display width accounting for wide CJK characters."""
    width = 0
    for ch in text:
        width += 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
    return width


def pad_right(text: str, width: int) -> str:
    """Pad text on the right to reach the desired terminal display width."""
    padding = max(0, width - display_width(text))
    return text + (" " * padding)


def run_cmd(args: list[str], timeout: float = 1.5, env: dict[str, str] | None = None) -> str | None:
    """Run a command and return stripped stdout, or None on failure/timeout."""
    try:
        proc = subprocess.run(
            args,
            capture_output=True,
            text=True,
            timeout=timeout,
            env=env,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if proc.returncode != 0:
        return None
    return proc.stdout.strip()


def format_uptime(seconds: float) -> str:
    """Format uptime seconds in Chinese."""
    total_minutes = int(seconds // 60)
    if total_minutes < 1:
        return "不到 1 分钟"
    days, rem_minutes = divmod(total_minutes, 1440)
    hours, minutes = divmod(rem_minutes, 60)
    parts: list[str] = []
    if days:
        parts.append(f"{days} 天")
    if hours:
        parts.append(f"{hours} 小时")
    if minutes or not parts:
        parts.append(f"{minutes} 分钟")
    return " ".join(parts)


def collect_system() -> dict:
    """Collect OS, kernel, hostname, uptime, load, user, and shell info."""
    os_name = None
    os_release = Path("/etc/os-release")
    if os_release.is_file():
        try:
            for line in os_release.read_text(encoding="utf-8", errors="replace").splitlines():
                if line.startswith("PRETTY_NAME="):
                    os_name = line.split("=", 1)[1].strip().strip('"').strip("'")
                    break
        except OSError:
            pass
    if not os_name:
        os_name = platform.platform()

    uptime_seconds = None
    uptime_str = "未知"
    uptime_path = Path("/proc/uptime")
    if uptime_path.is_file():
        try:
            first_field = uptime_path.read_text(encoding="utf-8", errors="replace").split()[0]
            uptime_seconds = float(first_field)
            uptime_str = format_uptime(uptime_seconds)
        except (OSError, ValueError, IndexError):
            pass

    load_avg = None
    try:
        l1, l5, l15 = os.getloadavg()
        load_avg = f"{l1:.2f} / {l5:.2f} / {l15:.2f}"
    except OSError:
        load_avg = "未知"

    user = os.environ.get("USER")
    if not user:
        try:
            user = pwd.getpwuid(os.getuid()).pw_name
        except KeyError:
            user = str(os.getuid())

    return {
        "hostname": socket.gethostname(),
        "os": os_name,
        "kernel": platform.release(),
        "arch": platform.machine(),
        "uptime_seconds": round(uptime_seconds, 1) if uptime_seconds is not None else None,
        "uptime": uptime_str,
        "load_avg": load_avg,
        "user": user,
        "shell": os.environ.get("SHELL", ""),
    }


def _safe_int(value: str | None) -> int | None:
    if value is None:
        return None
    try:
        return int(float(value))
    except ValueError:
        return None


def _safe_float(value: str | None) -> float | None:
    if value is None:
        return None
    try:
        return float(value)
    except ValueError:
        return None


def collect_cpu() -> dict:
    """Collect CPU model, core/thread counts, frequency, and virtualization info."""
    env = os.environ.copy()
    env["LC_ALL"] = "C"

    lscpu_data: dict[str, str] = {}
    if shutil.which("lscpu"):
        out = run_cmd(["lscpu"], env=env)
        if out:
            for line in out.splitlines():
                if ":" in line:
                    key, val = line.split(":", 1)
                    lscpu_data[key.strip()] = val.strip()

    model = lscpu_data.get("Model name")
    logical_cpus = _safe_int(lscpu_data.get("CPU(s)"))
    cores_per_socket = _safe_int(lscpu_data.get("Core(s) per socket"))
    sockets = _safe_int(lscpu_data.get("Socket(s)"))
    threads_per_core = _safe_int(lscpu_data.get("Thread(s) per core"))
    physical_cores = (
        cores_per_socket * sockets
        if cores_per_socket is not None and sockets is not None
        else None
    )
    max_mhz = _safe_float(lscpu_data.get("CPU max MHz"))
    cur_mhz = _safe_float(lscpu_data.get("CPU MHz"))
    hypervisor = lscpu_data.get("Hypervisor vendor")
    virtualization = lscpu_data.get("Virtualization")

    cpuinfo_path = Path("/proc/cpuinfo")
    if cpuinfo_path.is_file() and (not model or cur_mhz is None):
        try:
            for line in cpuinfo_path.read_text(encoding="utf-8", errors="replace").splitlines():
                if ":" not in line:
                    continue
                k, v = [part.strip() for part in line.split(":", 1)]
                if k == "model name" and not model:
                    model = v
                elif k == "cpu MHz" and cur_mhz is None:
                    cur_mhz = _safe_float(v)
                if model and cur_mhz is not None:
                    break
        except OSError:
            pass

    if logical_cpus is None:
        logical_cpus = os.cpu_count()

    freq_mhz = max_mhz if max_mhz is not None else cur_mhz

    return {
        "model": model or platform.processor() or "未知",
        "logical_cpus": logical_cpus,
        "physical_cores": physical_cores,
        "threads_per_core": threads_per_core,
        "sockets": sockets,
        "freq_mhz": round(freq_mhz, 1) if freq_mhz is not None else None,
        "hypervisor": hypervisor,
        "virtualization": virtualization,
    }


def collect_gpu() -> dict:
    """Collect GPU or DRM display device information."""
    if shutil.which("nvidia-smi"):
        out = run_cmd(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"],
            timeout=2.0,
        )
        if out:
            devices = [line.strip() for line in out.splitlines() if line.strip()]
            if devices:
                return {"devices": devices, "summary": "; ".join(devices)}

    if shutil.which("lspci"):
        out = run_cmd(["lspci"], timeout=2.0)
        if out:
            matches = []
            for line in out.splitlines():
                if any(tag in line for tag in ("VGA", "3D controller", "Display controller")):
                    desc = line.split(": ", 1)[1].strip() if ": " in line else line.strip()
                    matches.append(desc)
            if matches:
                return {"devices": matches, "summary": "; ".join(matches)}

    drm_dir = Path("/sys/class/drm")
    if drm_dir.is_dir():
        cards = sorted(
            p.name for p in drm_dir.iterdir() if re.fullmatch(r"card\d+", p.name)
        )
        connectors = sorted(
            p.name for p in drm_dir.iterdir() if re.match(r"card\d+-", p.name)
        )
        if any("Virtual" in name for name in connectors):
            return {
                "devices": connectors,
                "summary": f"虚拟显示设备 (DRM: {', '.join(connectors)})",
            }
        if cards:
            return {
                "devices": cards,
                "summary": f"DRM 显示设备 ({', '.join(cards)})，未检测到独立 GPU",
            }

    return {"devices": [], "summary": "未检测到独立 GPU"}


def collect_memory() -> dict:
    """Collect RAM and swap usage from /proc/meminfo."""
    meminfo: dict[str, int] = {}
    mem_path = Path("/proc/meminfo")
    if mem_path.is_file():
        try:
            for line in mem_path.read_text(encoding="utf-8", errors="replace").splitlines():
                if ":" not in line:
                    continue
                key, rest = line.split(":", 1)
                tokens = rest.strip().split()
                if tokens:
                    meminfo[key] = int(tokens[0]) * 1024
        except (OSError, ValueError):
            pass

    total = meminfo.get("MemTotal", 0)
    if "MemAvailable" in meminfo:
        available = meminfo["MemAvailable"]
        used = max(0, total - available)
    else:
        free = meminfo.get("MemFree", 0)
        buffers = meminfo.get("Buffers", 0)
        cached = meminfo.get("Cached", 0)
        available = free + buffers + cached
        used = max(0, total - available)

    percent = round((used / total) * 100, 1) if total > 0 else 0.0

    swap_total = meminfo.get("SwapTotal", 0)
    swap_free = meminfo.get("SwapFree", 0)
    swap_used = max(0, swap_total - swap_free)
    swap_percent = round((swap_used / swap_total) * 100, 1) if swap_total > 0 else 0.0

    return {
        "total_bytes": total,
        "used_bytes": used,
        "available_bytes": available,
        "percent": percent,
        "swap_total_bytes": swap_total,
        "swap_used_bytes": swap_used,
        "swap_percent": swap_percent,
    }


def _mount_priority(mountpoint: str, cwd: str) -> tuple[int, int, int, str]:
    if mountpoint == "/":
        return (0, 0, 0, mountpoint)
    if mountpoint == cwd or mountpoint in PRIORITY_MOUNTPOINTS:
        return (1, 0, len(mountpoint), mountpoint)
    return (2, mountpoint.count("/"), len(mountpoint), mountpoint)


def collect_disks() -> dict:
    """Collect deduplicated mounted filesystem usage and physical block disks."""
    cwd = os.getcwd()
    by_dev: dict[int, tuple[tuple[int, int, int, str], dict]] = {}

    mounts_path = Path("/proc/mounts")
    if mounts_path.is_file():
        try:
            lines = mounts_path.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            lines = []
        for line in lines:
            if not line.strip():
                continue
            if line.startswith(" "):
                parts = line.split()
                if len(parts) < 2:
                    continue
                device, mountpoint, fstype = "", parts[0], parts[1]
            else:
                parts = line.split()
                if len(parts) < 3:
                    continue
                device, mountpoint, fstype = parts[0], parts[1], parts[2]

            mountpoint = mountpoint.replace("\\040", " ")
            if fstype in PSEUDO_FS_TYPES:
                continue
            if not os.path.isdir(mountpoint):
                continue

            try:
                dev_id = os.stat(mountpoint).st_dev
                vfs = os.statvfs(mountpoint)
            except OSError:
                continue

            total = vfs.f_blocks * vfs.f_frsize
            if total <= 0:
                continue
            avail = vfs.f_bavail * vfs.f_frsize
            used = max(0, (vfs.f_blocks - vfs.f_bfree) * vfs.f_frsize)
            percent = round((used / total) * 100, 1)

            priority = _mount_priority(mountpoint, cwd)
            entry = {
                "mountpoint": mountpoint,
                "device": device or "-",
                "fstype": fstype,
                "total_bytes": total,
                "used_bytes": used,
                "avail_bytes": avail,
                "percent": percent,
            }
            existing = by_dev.get(dev_id)
            if existing is None or priority < existing[0]:
                by_dev[dev_id] = (priority, entry)

    filesystems = [item[1] for item in sorted(by_dev.values(), key=lambda x: x[0])]

    block_devices: list[dict] = []
    if shutil.which("lsblk"):
        out = run_cmd(["lsblk", "-d", "-n", "-o", "NAME,SIZE,TYPE,MODEL"])
        if out:
            for line in out.splitlines():
                parts = line.split(None, 3)
                if len(parts) < 3:
                    continue
                name, size, dev_type = parts[0], parts[1], parts[2]
                if dev_type != "disk":
                    continue
                model = parts[3].strip() if len(parts) > 3 else ""
                block_devices.append({"name": name, "size": size, "model": model})

    return {"filesystems": filesystems, "block_devices": block_devices}


def collect_network() -> list[dict]:
    """Collect active non-loopback network addresses."""
    interfaces: list[dict] = []
    if shutil.which("ip"):
        out = run_cmd(["ip", "-o", "addr", "show"])
        if out:
            for line in out.splitlines():
                parts = line.split()
                if len(parts) < 4:
                    continue
                iface = parts[1]
                family = parts[2]
                addr = parts[3]
                if iface == "lo" or family not in ("inet", "inet6"):
                    continue
                if family == "inet6" and addr.lower().startswith("fe80::"):
                    continue
                interfaces.append({"interface": iface, "family": family, "address": addr})
    return interfaces


def collect_runtimes() -> dict[str, str]:
    """Collect installed language and tool runtime versions."""
    checks = [
        ("Python", "python3", ["--version"], lambda s: s.replace("Python ", "")),
        ("Node.js", "node", ["--version"], lambda s: s),
        ("Go", "go", ["version"], lambda s: s.split()[2] if len(s.split()) >= 3 else s),
        ("Git", "git", ["--version"], lambda s: s.replace("git version ", "")),
        (
            "Docker",
            "docker",
            ["--version"],
            lambda s: s.replace("Docker version ", "").split(",")[0],
        ),
    ]
    runtimes: dict[str, str] = {}
    for label, binary, args, parser in checks:
        if not shutil.which(binary):
            continue
        out = run_cmd([binary, *args], timeout=2.0)
        if out:
            first_line = out.splitlines()[0].strip()
            runtimes[label] = parser(first_line)
    return runtimes


def collect_all() -> dict:
    """Gather all local machine configuration sections."""
    return {
        "system": collect_system(),
        "cpu": collect_cpu(),
        "gpu": collect_gpu(),
        "memory": collect_memory(),
        "disks": collect_disks(),
        "network": collect_network(),
        "runtimes": collect_runtimes(),
    }


def render_text(data: dict, use_color: bool) -> str:
    """Format collected system information as aligned Chinese terminal text."""
    bold = "\033[1m" if use_color else ""
    cyan = "\033[36m" if use_color else ""
    dim = "\033[2m" if use_color else ""
    reset = "\033[0m" if use_color else ""

    label_width = 14
    lines: list[str] = []

    def add_section(title: str) -> None:
        if lines:
            lines.append("")
        lines.append(f"{bold}{cyan}=== {title} ==={reset}")

    def add_kv(label: str, value: str) -> None:
        key_with_colon = label + ":"
        target_width = max(label_width, display_width(key_with_colon) + 1)
        lines.append(f"  {dim}{pad_right(key_with_colon, target_width)}{reset}{value}")

    sys_info = data["system"]
    add_section("系统信息")
    add_kv("主机名", sys_info["hostname"])
    add_kv("操作系统", sys_info["os"])
    add_kv("内核版本", sys_info["kernel"])
    add_kv("系统架构", sys_info["arch"])
    add_kv("运行时间", sys_info["uptime"])
    add_kv("系统负载", sys_info["load_avg"])
    user_shell = sys_info["user"]
    if sys_info["shell"]:
        user_shell = f"{user_shell} ({sys_info['shell']})"
    add_kv("当前用户", user_shell)

    cpu = data["cpu"]
    add_section("处理器")
    add_kv("CPU 型号", cpu["model"])
    core_parts: list[str] = []
    if cpu["physical_cores"] is not None:
        core_parts.append(f"{cpu['physical_cores']} 物理核心")
    if cpu["logical_cpus"] is not None:
        core_parts.append(f"{cpu['logical_cpus']} 逻辑线程")
    if cpu["sockets"] is not None and cpu["sockets"] > 1:
        core_parts.append(f"{cpu['sockets']} 插槽")
    add_kv("核心线程", " / ".join(core_parts) if core_parts else "未知")
    if cpu["freq_mhz"] is not None:
        add_kv("CPU 频率", f"{cpu['freq_mhz']:.0f} MHz")
    if cpu["hypervisor"] or cpu["virtualization"]:
        virt_parts = [p for p in (cpu["virtualization"], cpu["hypervisor"]) if p]
        add_kv("虚拟化", " / ".join(virt_parts))

    gpu = data["gpu"]
    add_section("显卡 / 显示")
    add_kv("显示设备", gpu["summary"])

    mem = data["memory"]
    add_section("内存与交换空间")
    if mem["total_bytes"] > 0:
        mem_text = (
            f"{human_bytes(mem['used_bytes'])} / {human_bytes(mem['total_bytes'])} "
            f"({mem['percent']:.1f}% 已用, 可用 {human_bytes(mem['available_bytes'])})"
        )
    else:
        mem_text = "未知"
    add_kv("物理内存", mem_text)
    if mem["swap_total_bytes"] > 0:
        swap_text = (
            f"{human_bytes(mem['swap_used_bytes'])} / {human_bytes(mem['swap_total_bytes'])} "
            f"({mem['swap_percent']:.1f}%)"
        )
    else:
        swap_text = "未启用"
    add_kv("交换空间", swap_text)

    disks = data["disks"]
    add_section("磁盘与文件系统")
    if disks["filesystems"]:
        for fs in disks["filesystems"]:
            usage = (
                f"{human_bytes(fs['used_bytes'])} / {human_bytes(fs['total_bytes'])} "
                f"({fs['percent']:.1f}%, 可用 {human_bytes(fs['avail_bytes'])}) "
                f"[{fs['fstype']}]"
            )
            add_kv(fs["mountpoint"], usage)
    else:
        add_kv("挂载点", "未检测到持久化文件系统")

    if disks["block_devices"]:
        dev_items = [
            f"{d['name']} ({d['size']}{', ' + d['model'] if d['model'] else ''})"
            for d in disks["block_devices"]
        ]
        add_kv("块设备", "; ".join(dev_items))

    net = data["network"]
    add_section("网络接口")
    if net:
        for item in net:
            add_kv(item["interface"], f"{item['address']} ({item['family']})")
    else:
        add_kv("网络地址", "仅环回接口 (127.0.0.1)")

    runtimes = data["runtimes"]
    if runtimes:
        add_section("常用运行时")
        for name, ver in runtimes.items():
            add_kv(name, ver)

    return "\n".join(lines)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse CLI arguments."""
    parser = argparse.ArgumentParser(
        prog="sysinfo",
        description="打印本机硬件、系统、内存、磁盘、网络和运行时配置。",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="以 JSON 格式输出系统配置",
    )
    parser.add_argument(
        "--no-color",
        action="store_true",
        help="禁用 ANSI 彩色输出",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    """Entry point for sysinfo CLI."""
    args = parse_args(argv)
    data = collect_all()
    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return 0
    use_color = (
        not args.no_color
        and sys.stdout.isatty()
        and os.environ.get("NO_COLOR") is None
    )
    print(render_text(data, use_color=use_color))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
