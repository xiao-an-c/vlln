// @vlln/dsh-plugin-better-sidebar-services Java 服务探测器。
// 浅层规则（需求 2）：只读目录顶层 pom.xml / build.gradle(.kts) 与已构建产物
// target|build/libs 下的 jar；不碰 ~/.m2，不跑 dependency:tree（需求 3）。
import { existsSync, statSync } from 'node:fs'
import { readFile, access, constants, readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { makeTarget, type RunTarget, type ServiceDetector } from './types'

/** 每项目最多产出的目标数。 */
const MAX_TARGETS_PER_PROJECT = 6

/** 返回 dir 下第一个存在的文件路径。 */
function firstExisting(dir: string, names: string[]): string | null {
  for (const n of names) {
    const p = join(dir, n)
    if (existsSync(p)) return p
  }
  return null
}

async function canExec(p: string): Promise<boolean> {
  try {
    await access(p, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** 候选可执行 jar：路径 + 文件名 + mtime（用于「取最新两个」排序）。 */
interface JarInfo {
  abs: string
  name: string
  mtime: number
}

/** 收集 target/ 与 build/libs/ 下的候选 jar，按 mtime 新→旧排序；跳过 sources/javadoc/tests/original。 */
async function collectJars(dir: string): Promise<JarInfo[]> {
  const jars: JarInfo[] = []
  for (const sub of ['target', join('build', 'libs')]) {
    const absDir = join(dir, sub)
    let entries: string[]
    try {
      entries = await readdir(absDir)
    } catch {
      continue
    }
    for (const f of entries) {
      if (!f.endsWith('.jar')) continue
      if (/-(sources|javadoc|tests)\.jar$/.test(f)) continue
      if (/^original-/.test(f)) continue
      const abs = join(absDir, f)
      const st = statSync(abs, { throwIfNoEntry: false })
      if (st?.isFile()) jars.push({ abs, name: f, mtime: st.mtimeMs })
    }
  }
  jars.sort((a, b) => b.mtime - a.mtime)
  return jars
}

/** Java 探测器：Spring Boot（mvn/gradle + wrapper）与已构建 jar → java -jar。 */
export const javaDetector: ServiceDetector = {
  kind: 'java',

  hasMarker(dir: string): boolean {
    return (
      existsSync(join(dir, 'pom.xml')) ||
      existsSync(join(dir, 'build.gradle')) ||
      existsSync(join(dir, 'build.gradle.kts'))
    )
  },

  async detect(dir: string): Promise<RunTarget[]> {
    const targets: RunTarget[] = []

    // Maven + Spring Boot → spring-boot:run（优先 mvnw wrapper）
    // 多模块聚合 pom（含 <module>）跳过：在父上跑 spring-boot:run 必然找不到主类，
    // 可启动的是子模块（扫描器会下钻到各模块）
    const pom = await readFile(join(dir, 'pom.xml'), 'utf8').catch(() => null)
    const mavenContainer = pom !== null && /<module\s*>/.test(pom)
    if (pom && pom.includes('spring-boot-maven-plugin') && !mavenContainer) {
      const wrapper = firstExisting(dir, ['mvnw'])
      if (wrapper && (await canExec(wrapper))) {
        targets.push(makeTarget(dir, 'java', 'spring-boot:run', wrapper, ['spring-boot:run'], './mvnw spring-boot:run'))
      } else {
        targets.push(makeTarget(dir, 'java', 'spring-boot:run', 'mvn', ['spring-boot:run'], 'mvn spring-boot:run'))
      }
    }

    // 弱信号推断：pom 声明了 spring-boot-starter 且存在 src/main/resources/application.{yml,yaml,properties}
    // 的非容器工程 → mvn spring-boot:run（标注「推断」）。覆盖 IDE 运行型工程（插件既未声明也未被
    // 父 pom 管理）；若插件确实无法解析，启动会在日志里给出明确报错，可用自定义命令兜底。
    if (
      !targets.some((t) => t.name === 'spring-boot:run') &&
      !mavenContainer &&
      pom &&
      /spring-boot-starter/.test(pom)
    ) {
      const hasAppCfg = ['application.yml', 'application.yaml', 'application.properties'].some((f) =>
        existsSync(join(dir, 'src', 'main', 'resources', f)),
      )
      if (hasAppCfg) {
        const wrapper = firstExisting(dir, ['mvnw'])
        if (wrapper && (await canExec(wrapper))) {
          targets.push(makeTarget(dir, 'java', 'spring-boot:run', wrapper, ['spring-boot:run'], './mvnw spring-boot:run（推断）'))
        } else {
          targets.push(makeTarget(dir, 'java', 'spring-boot:run', 'mvn', ['spring-boot:run'], 'mvn spring-boot:run（推断）'))
        }
      }
    }

    // Gradle + Spring Boot → bootRun（优先 gradlew wrapper）
    const gradleBuild = firstExisting(dir, ['build.gradle', 'build.gradle.kts'])
    if (gradleBuild) {
      const text = await readFile(gradleBuild, 'utf8').catch(() => '')
      if (/org\.springframework\.boot/.test(text) || /bootRun\s*[({]/.test(text)) {
        const wrapper = firstExisting(dir, ['gradlew'])
        if (wrapper) {
          targets.push(makeTarget(dir, 'java', 'bootRun', wrapper, ['bootRun'], './gradlew bootRun'))
        } else {
          targets.push(makeTarget(dir, 'java', 'bootRun', 'gradle', ['bootRun'], 'gradle bootRun'))
        }
      }
    }

    // 已构建 jar → java -jar（取最新修改的两个，跳过 sources/javadoc/tests/original）
    const jars = await collectJars(dir)
    for (const j of jars.slice(0, 2)) {
      const rel = relative(dir, j.abs) || j.name
      targets.push(makeTarget(dir, 'java', j.name, 'java', ['-jar', rel], `java -jar ${rel}`))
    }

    return targets.slice(0, MAX_TARGETS_PER_PROJECT)
  },
}
