# -*- coding: utf-8 -*-
import argparse
import os
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

# 入口脚本引导：把套件根目录加入 sys.path，以便使用绝对包导入
_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

from running.client import RunningClient
from config_loader import get_wire_profile


def main():
    parser = argparse.ArgumentParser(description="运动世界 7.3.92 跑步提交与 OBS 归档终端")
    parser.add_argument("-t", "--token", required=True, help="登录 Token")
    parser.add_argument("-u", "--uid", required=True, help="用户 UID")
    parser.add_argument("--unid", help="学校 UNID")
    parser.add_argument("-d", "--distance", type=int, default=2150, help="跑步目标距离 (米)")
    parser.add_argument("-s", "--seconds", type=int, default=760, help="跑步总耗时 (秒)")
    parser.add_argument("-m", "--mode", type=int, default=1, choices=[1, 4, 6],
                        help="运动类型: 1计分跑 4自由跑 6户外跑")
    parser.add_argument("--center", default="", help="自由跑/户外跑轨迹锚点 lat,lng")
    args = parser.parse_args()

    center = None
    if args.center:
        try:
            lat_s, lng_s = args.center.split(",", 1)
            center = (float(lat_s), float(lng_s))
        except ValueError:
            parser.error("--center 应为 lat,lng")
    client = RunningClient(uid=args.uid, token=args.token, unid=args.unid,
                           wire_profile=get_wire_profile())
    res = client.execute_full_run(
        target_distance_m=args.distance,
        target_time_sec=args.seconds,
        sport_type=args.mode,
        progress_callback=print,
        center=center,
    )

    mode_name = {1: "计分跑", 4: "自由跑", 6: "户外跑"}.get(args.mode, str(args.mode))
    if res.success:
        valid_str = "达标" if res.is_valid else "未达标"
        print(f"跑步提交: 成功 模式={mode_name} rrid={res.rrid} 里程={res.total_distance}m 耗时={res.total_time}s 状态={valid_str}")
    else:
        print(f"跑步提交: 失败 模式={mode_name} code={res.error_code} 原因={res.message}")


if __name__ == "__main__":
    main()
