import { defineConfig, type DefaultTheme } from 'vitepress'
import { CURRICULUM } from './curriculum'

const rawBase = process.env.VITEPRESS_BASE || '/'
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`

function tokenizeChineseAware(text: string): string[] {
  const tokens = new Set<string>()
  const g = globalThis as { __dcZhSegmenter?: Intl.Segmenter | null }
  if (g.__dcZhSegmenter === undefined) {
    g.__dcZhSegmenter =
      typeof Intl !== 'undefined' && 'Segmenter' in Intl
        ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
        : null
  }
  const segInst = g.__dcZhSegmenter
  const baseParts = text
    .toLowerCase()
    .split(/[\s\p{P}\p{S}]+/u)
    .filter(Boolean)

  for (const part of baseParts) {
    tokens.add(part)
    if (/[\u4e00-\u9fff]/.test(part)) {
      if (segInst) {
        for (const seg of segInst.segment(part)) {
          const word = seg.segment.trim()
          if (word) {
            tokens.add(word)
            if (/^[\u4e00-\u9fff]{3,}$/.test(word)) {
              for (let i = 0; i < word.length - 1; i++) {
                tokens.add(word.slice(i, i + 2))
              }
            }
          }
        }
      }
      const cjkRuns = part.match(/[\u4e00-\u9fff]{2,}/g) || []
      for (const run of cjkRuns) {
        for (let i = 0; i < run.length - 1; i++) {
          tokens.add(run.slice(i, i + 2))
        }
      }
    }
  }

  return Array.from(tokens)
}

function buildSidebar(): DefaultTheme.SidebarMulti {
  const sidebar: DefaultTheme.SidebarMulti = {}
  for (const track of CURRICULUM) {
    const mainItems: DefaultTheme.SidebarItem[] = []
    const groupedMap = new Map<string, DefaultTheme.SidebarItem[]>()

    for (const ch of track.chapters) {
      const item: DefaultTheme.SidebarItem = {
        text: ch.title,
        link: ch.link
      }
      if (ch.group) {
        const list = groupedMap.get(ch.group)
        if (list) {
          list.push(item)
        } else {
          groupedMap.set(ch.group, [item])
        }
      } else {
        mainItems.push(item)
      }
    }

    const groups: DefaultTheme.SidebarItem[] = []
    if (mainItems.length > 0) {
      groups.push({
        text: `${track.icon} ${track.title}`,
        items: mainItems
      })
    }

    for (const [groupName, items] of groupedMap.entries()) {
      groups.push({
        text: groupName,
        collapsed: false,
        items
      })
    }

    groups.push({
      text: '快捷切换专栏',
      items: CURRICULUM.filter((other) => other.key !== track.key).map((other) => ({
        text: `${other.icon} ${other.title}`,
        link: other.indexLink
      }))
    })

    sidebar[`/${track.key}/`] = groups
  }
  return sidebar
}

export default defineConfig({
  base,
  lang: 'zh-CN',
  title: 'DevCraft',
  titleTemplate: ':title | DevCraft · 全栈与 AI 实战指南',
  description: '面向工程一线的全栈开发、云原生运维与 AI 应用体系化知识库',
  cleanUrls: true,
  lastUpdated: false,
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${base}favicon.svg` }],
    ['meta', { name: 'theme-color', content: '#2563EB' }]
  ],
  markdown: {
    lineNumbers: true,
    config(md) {
      const defaultFence = md.renderer.rules.fence
      md.renderer.rules.fence = (tokens, idx, options, env, self) => {
        const token = tokens[idx]
        const info = token.info ? token.info.trim().toLowerCase() : ''
        if (info === 'mermaid') {
          const encoded = Buffer.from(token.content.trim(), 'utf-8').toString('base64')
          return `<MermaidDiagram encoded="${encoded}" />\n`
        }
        return defaultFence ? defaultFence(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options)
      }
    }
  },
  themeConfig: {
    logo: '/logo.svg',
    siteTitle: 'DevCraft',
    nav: [
      { text: '首页', link: '/' },
      { text: '学习路线', link: '/roadmap/', activeMatch: '^/roadmap/' },
      { text: '后端与架构', link: '/backend/', activeMatch: '^/backend/' },
      { text: '前端开发', link: '/frontend/', activeMatch: '^/frontend/' },
      { text: '云原生与运维', link: '/devops/', activeMatch: '^/devops/' },
      { text: 'AI 工程实战', link: '/ai/', activeMatch: '^/ai/' },
      { text: '实战踩坑录', link: '/troubleshooting/', activeMatch: '^/troubleshooting/' }
    ],
    sidebar: buildSidebar(),
    outline: {
      level: [2, 3],
      label: '本页目录'
    },
    docFooter: {
      prev: '上一篇',
      next: '下一篇'
    },
    returnToTopLabel: '返回顶部',
    sidebarMenuLabel: '专栏目录',
    darkModeSwitchLabel: '外观主题',
    lightModeSwitchTitle: '切换到浅色模式',
    darkModeSwitchTitle: '切换到深色模式',
    langMenuLabel: '切换语言',
    skipToContentLabel: '跳至正文',
    search: {
      provider: 'local',
      options: {
        miniSearch: {
          options: {
            tokenize: tokenizeChineseAware
          },
          searchOptions: {
            fuzzy: 0.2,
            prefix: true,
            boost: { title: 4, text: 2, titles: 1 }
          }
        },
        translations: {
          button: {
            buttonText: '搜索全站知识',
            buttonAriaLabel: '搜索全站知识'
          },
          modal: {
            displayDetails: '显示详细摘要',
            resetButtonTitle: '清空关键词',
            backButtonTitle: '关闭搜索',
            noResultsText: '未找到相关内容，试试更短的关键词（如 缓存、Agent、Docker）',
            footer: {
              selectText: '选择',
              selectKeyAriaLabel: '回车确认',
              navigateText: '切换',
              navigateUpKeyAriaLabel: '向上移动',
              navigateDownKeyAriaLabel: '向下移动',
              closeText: '关闭',
              closeKeyAriaLabel: '退出搜索'
            }
          }
        }
      }
    },
    footer: {
      message: '零服务器 · 零数据库 · 纯静态构建 · 面向工程一线的体系化学习站点',
      copyright: 'DevCraft · 全栈与 AI 实战指南 · Built with VitePress'
    }
  }
})
