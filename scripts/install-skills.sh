#!/usr/bin/env bash
set -euo pipefail

# 一键安装 Pixel Barista / nb3-pixel-scene-craft 等距像素工作流 Skill 到本项目 .agents/skills/
mkdir -p .agents/skills

echo "正在安装 nb3-pixel-scene-craft（等距像素场景管线）..."
if [ ! -d ".agents/skills/nb3-pixel-scene-craft" ]; then
  git clone https://github.com/cayden970207/nb3-pixel-scene-craft.git .agents/skills/nb3-pixel-scene-craft
else
  echo "已存在 .agents/skills/nb3-pixel-scene-craft，跳过克隆。"
fi

echo ""
echo "如需整套 Pixel Barista 合集（含角色精灵与动态像素水体），可访问："
echo "https://github.com/cayden970207/pixel-barista"
echo "完成！"
