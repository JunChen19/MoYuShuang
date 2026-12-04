# 拧螺丝

从「游戏」切换到「拧螺丝」进入拆卸台。入口为 `/games/screw-sort`，游客和登录用户都可以游玩。五道原创关卡包含 12 至 18 颗螺丝。

- 点击暴露的螺丝。上层板遮住螺丝时，先拆上层板。每块板在最后一颗螺丝移除后掉落。
- 同时开放两个分类盒，每盒装三颗同色螺丝。装满后换上队列中的下一个盒子，暂存区中的同色螺丝会自动归位。
- 当前没有匹配盒子的螺丝进入暂存位。占满五格会结束本次尝试。拆完全部螺丝即可过关。
- 「重开」和「重试本关」都会重置本关。「下一关」开始下一组板件。浏览器按游客或登录账号分别保存当前关卡，重新进入时从该关开局。

关卡的板件、颜色、垂直层级和排列通过 `src/features/screw-sort/model.ts` 中的 `levels` 配置。遮挡判断将螺丝中心映射到上层板的局部坐标，再检查螺丝圆周是否与上层板相交。界面和板件由 CSS 绘制，螺丝控件提供颜色和遮挡状态，支持键盘导航。当前关卡存放在浏览器，页面无需游戏服务接口。

玩法调研参考了按颜色归盒、拆空后板块脱落、暂存满格失败等机制，以及不匹配螺丝先暂存的规则。本站使用自制界面、板件排列和关卡。 [FunSpace 的 Nuts Out 商店说明](https://play.google.com/store/apps/details?id=com.funspace.nutsout) · [Joymaster 的 3D Bolt Master 商店说明](https://play.google.com/store/apps/details?id=com.screw3d.match.nuts.bolts.pin.jam.away.puzzle)
