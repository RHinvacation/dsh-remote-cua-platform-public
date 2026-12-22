// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/* 控制台新手教程 / 新功能速览的配置与触发入口 */

export const RELEASE_VERSION = '2026.12.16';
export const RELEASE_LABEL = '2026 年 12 月更新';
export const ONBOARD_KEY = 'dsh-console-onboard-v1';
export const RELEASE_KEY = 'dsh-console-release-v1';

export const RELEASE_HIGHLIGHTS = [
  '使用指引改为分 Tab 浏览，按主题快速查看',
  '新手教程：新用户首次进入自动引导',
  '受控设备教程：5 步配对、环境说明与常见问题',
  '新功能速览：版本更新时自动提醒本次变化',
];

export const TOURS = {
  welcome: {
    id: 'welcome',
    badge: '新手教程',
    finishLabel: '完成教程',
    steps: [
      {
        route: '/',
        target: null,
        placement: 'center',
        title: '欢迎使用控制台',
        desc: '这里是你的个人工作台。花 1 分钟跟着指引，认识权限、API Key、实例和受控设备，就可以开始使用全部服务了。',
        bullets: ['申请并查看 DSH 访问权限', '配置模型 API Key', '管理自己的实例与受控电脑'],
      },
      {
        route: '/',
        target: '[data-tour="nav-home"]',
        placement: 'right',
        title: '概览：账号状态一眼掌握',
        desc: '登录后默认进入概览，查看访问权限、实例、API Key 与最近动态；左下角可以切换主题，侧栏下方可返回导航页。',
      },
      {
        route: '/permission',
        target: '[data-tour="permission-status"]',
        placement: 'bottom',
        title: '第一步：确认 DSH 访问权限',
        desc: '在这里查看授权等级、到期时间与剩余次数；还没有权限或次数用完时，在下方填写用途提交申请，管理员审批通过后会自动准备你的实例。',
      },
      {
        route: '/key',
        target: '[data-tour="key-form"]',
        placement: 'bottom',
        title: '配置模型 API Key',
        desc: '把自己的 DeepSeek API Key 粘贴到这里并保存。Key 会加密保存并只注入到你的实例；保存、删除或切换 Key 后实例会重启约 10–20 秒。',
      },
      {
        route: '/instance',
        target: '[data-tour="instance-panel"]',
        placement: 'bottom',
        title: '我的实例：查看状态并进入 DSH',
        desc: '普通用户实例空闲 60 分钟会自动停止，下次访问时自动启动；重启会中断正在进行的对话与任务。准备好后，从概览或这里点击「进入 DSH」。',
      },
      {
        route: '/devices',
        target: '[data-tour="devices-add"]',
        placement: 'left',
        title: '受控设备：让 AI 远程操作你的电脑',
        desc: '点击「添加受控设备」生成一次性配对凭证，在目标电脑写入 Bridge 配置并启动，即可在这里看到在线状态、遥测和使用记录。完整步骤见「使用指引 → 受控设备教程」。',
      },
      {
        route: '/guide',
        target: '[data-tour="guide-tour-card"]',
        placement: 'bottom',
        title: '随时查看使用指引与新手教程',
        desc: '「使用指引」按主题整理了全部常用服务；新用户会看到这份新手教程，新版本上线时会弹出新功能速览，你也可以随时在这里重看。',
      },
      {
        route: '/',
        target: null,
        placement: 'center',
        title: '准备就绪，开始使用吧',
        desc: '建议先完成「我的权限」申请并配置 API Key，然后进入 DSH；需要远程操作电脑时，再到「受控设备」配对 Bridge。',
        finishLabel: '完成教程',
      },
    ],
  },
  whatsnew: {
    id: 'whatsnew',
    badge: '新功能速览',
    finishLabel: '我知道了',
    steps: [
      {
        route: '/',
        target: null,
        placement: 'center',
        title: '新功能上线 · ' + RELEASE_LABEL,
        desc: '本次更新带来了更清楚的控制台学习体系，以及受控设备的完整使用教程。',
        bullets: RELEASE_HIGHLIGHTS,
      },
      {
        route: '/guide',
        target: '[data-tour="nav-guide"]',
        placement: 'right',
        title: '使用指引：分 Tab 更好查',
        desc: '账号权限、API Key、实例、受控设备教程、活动与安全、常见问题各自成 Tab，只显示当前主题，不再翻一长页。',
      },
      {
        route: '/guide',
        target: '[data-tour="guide-tour-card"]',
        placement: 'bottom',
        title: '新手教程与新功能入口',
        desc: '新手教程会在新用户首次进入控制台时自动弹出；以后发布新版本时，已体验过的用户会收到「新功能速览」。两个教程都可以随时在这里重看。',
      },
      {
        route: '/devices',
        target: '[data-tour="devices-add"]',
        placement: 'left',
        title: '受控设备完整教程',
        desc: '使用指引新增了 Bridge 配对 5 步流程、Windows / Linux 配置说明、Wayland 注意事项、遥测字段解释和设备管理动作说明。',
      },
      {
        route: '/',
        target: null,
        placement: 'center',
        title: '更新了解完毕',
        desc: '继续使用控制台吧；本次更新内容已记录，不会再自动弹出。',
        finishLabel: '我知道了',
      },
    ],
  },
};

/** 从控制台任意位置重新打开教程（Guide 页面使用） */
export function startTour(tour = 'welcome') {
  try { window.dispatchEvent(new CustomEvent('dsh:start-tour', { detail: { tour } })); } catch (_) {}
}
