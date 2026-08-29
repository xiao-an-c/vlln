// @vlln/dsh-plugin-better-sidebar-services 服务发现数据模型。
// 数据模型（RunTarget/ServiceProject/ServiceRoot）与探测器扩展点。
// 扩展方式（需求 5）：为新语言/运行时实现 ServiceDetector，加入 src/detectors/index.ts
// 的 DETECTORS 数组即可，扫描器 / 进程管理 / UI 全部自动跟随，无需改动其他层。

/** 目标类别：node/java = 自动探测；custom = 清单目标与设置页自定义命令。 */
export type TargetKind = 'node' | 'java' | 'custom'

/** 一个可启动目标 = 一条启动命令的完整描述。 */
export interface RunTarget {
  /** 稳定唯一 id：`${dir}#${kind}#${name}`；自定义条目为 `custom:${id}` */
  targetId: string
  kind: TargetKind
  /** 所属项目目录（自定义条目 = 其 cwd） */
  projectId: string
  /** 所属扫描根目录（自定义条目 = '__custom__'） */
  rootId: string
  /** 显示名：npm script 名 / jar 文件名 / 自定义名 */
  name: string
  command: string
  args: string[]
  cwd: string
  /** 附加环境变量（覆盖继承值；manifest 目标使用） */
  env?: Record<string, string>
  /** 仅展示用的服务端口（manifest 目标可声明） */
  port?: number
  /** 人类可读命令行，如 "pnpm run dev" / "java -jar app.jar" */
  description: string
}

/** 项目 = 含启动目标的目录（单项目根目录或扫描根下的一级子目录）。 */
export interface ServiceProject {
  projectId: string
  rootId: string
  dir: string
  name: string
  /** 产生该目录目标的探测器 kinds（如 ["node"] / ["node","java"]） */
  kinds: string[]
  targets: RunTarget[]
  /** 项目描述文件声明的启动组（按列出顺序逐个启动），无则无组按钮 */
  groups?: Array<{ name: string; targetIds: string[] }>
}

/** 扫描根目录：自身是项目（单项目）或包含多个项目子目录（多项目）。 */
export interface ServiceRoot {
  rootId: string
  dir: string
  name: string
  /** 扫描失败原因（目录不存在 / 条目过多等）；有值时 projects 为空 */
  error?: string
  projects: ServiceProject[]
}

/** 探测器扩展点。 */
export interface ServiceDetector {
  kind: string
  /** 目录是否含本类型的项目标志文件（package.json / pom.xml / build.gradle...）；必须同步、廉价 */
  hasMarker(dir: string): boolean
  /** 浅层发现启动目标：只读目录顶层的描述文件，绝不进入 node_modules/.m2/依赖树（需求 3） */
  detect(dir: string): Promise<RunTarget[]>
}

/** 供探测器构造 RunTarget 的小工具，保证 targetId 规则统一。 */
export function makeTarget(
  dir: string,
  kind: TargetKind,
  name: string,
  command: string,
  args: string[],
  description: string,
): RunTarget {
  return {
    targetId: `${dir}#${kind}#${name}`,
    kind,
    projectId: dir,
    rootId: dir,
    name,
    command,
    args,
    cwd: dir,
    description,
  }
}
