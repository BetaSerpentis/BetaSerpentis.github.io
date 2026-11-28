#!/bin/sh
# 从 icons/icon-source.jpg（墩墩的照片）生成 PWA 图标
# 用法：sh tools/make-icons.sh    （依赖 ffmpeg：brew install ffmpeg）
set -e
cd "$(dirname "$0")/.."

SRC=icons/icon-source.jpg
CROP="crop=772:772:227:110"

# 源图 icon-source.jpg 为 1024×982（原图 1352×1297 缩小而来），裁剪框按此换算
tiny() { ffmpeg -y -loglevel error -i "$SRC" -vf "$CROP,scale=$1:$1:flags=lanczos" "$2"; }

tiny 512 icons/icon-512.png
tiny 192 icons/icon-192.png
tiny 180 icons/apple-touch-icon-180.png

# maskable（Android 会裁成圆形/水滴）：内容缩到 80% 安全区，四周用自身模糊背景填充
ffmpeg -y -loglevel error -i "$SRC" -filter_complex \
"[0:v]$CROP,scale=512:512:flags=lanczos,gblur=sigma=26,eq=brightness=-0.10[bg]; \
 [0:v]$CROP,scale=410:410:flags=lanczos[fg]; \
 [bg][fg]overlay=51:51" icons/icon-512-maskable.png

echo "✓ 已生成：icons/icon-192.png icons/icon-512.png icons/apple-touch-icon-180.png icons/icon-512-maskable.png"
