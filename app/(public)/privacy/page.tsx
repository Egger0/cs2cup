import type { Metadata } from 'next'
import Link from 'next/link'
import { PageMasthead } from '@/components/domain/Sections'
import styles from './privacy.module.css'

export const metadata: Metadata = {
  title: '隐私政策',
  description: '宁波理工电竞社官网如何处理账号、Google 登录、赛事报名和成员申请中的个人信息。',
}

export default function PrivacyPage() {
  return (
    <article className="section">
      <div className="wrap">
        <PageMasthead
          title="隐私政策"
          lede="宁波理工电竞社运营本网站。这份政策说明我们使用哪些信息、为什么使用，以及你如何管理自己的信息。"
          plain
        />
        <div className={styles.policy}>
          <p className={styles.date}>
            生效日期 <time dateTime="2026-12-04">2026 年 12 月 4 日</time>
          </p>

          <section>
            <h2>账号与网站功能</h2>
            <ul>
              <li>
                <strong>账号。</strong>
                我们使用你的用户名、显示名称和登录凭据维持账号。密码以哈希形式保存，通行密钥使用公开凭据验证。
              </li>
              <li>
                <strong>成员资格与赛事。</strong>
                申请成员资格或报名参赛时，我们处理你提交的身份或参与依据、联系方式、队伍和选手资料，用于审核、通知、签到和组织比赛。赛事页面可能公开队名、选手昵称、赛果和活动影像。申请和报名的联系方式供有权限的工作人员处理。
              </li>
              <li>
                <strong>互动和 QQ 绑定。</strong>
                你发布的留言和选择公开的主页资料可供他人查看。使用 QQ
                绑定时，我们处理群和成员标识、绑定关系，以及可取得的 QQ
                头像，用于群机器人识别账号和提供查询。参与竞猜时，昵称及可用头像可能出现在竞猜卡片或榜单中。
              </li>
            </ul>
          </section>

          <section>
            <h2>使用 Google 登录</h2>
            <p>
              当你选择 Google 登录，Google 会向官网提供登录凭证。我们验证凭证，读取 Google
              账号标识、邮箱及验证状态，并使用其中的姓名为新账号填写显示名称。Google
              提供的头像地址仅在解析凭证时短暂读取。你也可以选择官网提供的其他注册和登录方式。
            </p>
            <p>
              我们保存 Google 账号标识用于识别同一个账号。对于 Google
              能证明归属的邮箱，我们会在创建账号时保存已验证邮箱，或用它匹配已有账号。Google
              登录凭证只用于本次验证，验证后由官网 Cookie 维持登录。我们将收到的 Google
              信息用于注册、匹配账号和登录。赛事名单、QQ 群和竞猜榜单使用站内参与资料，Google
              登录邮箱和 Google 账号标识仅供账号系统使用。
            </p>
            <p>
              Google 按照自己的 <a href="https://policies.google.com/privacy">隐私权政策</a>{' '}
              处理授权过程。你可在{' '}
              <a href="https://myaccount.google.com/connections">Google 账号的第三方连接设置</a>{' '}
              撤销授权。撤销后，已创建的官网账号和本站会话需分别管理。
            </p>
          </section>

          <section>
            <h2>使用 Discord 或 GitHub 登录</h2>
            <p>
              当你选择 Discord 或 GitHub
              登录，官网使用授权码换取访问凭证，读取该平台的账号标识、用户名、显示名称、头像地址和可取得的邮箱。我们保存账号标识及可取得的用户名、头像地址和邮箱，用于关联账号。新账号可以用平台提供的姓名或用户名作为站内显示名称。
            </p>
            <p>
              只有经平台验证的邮箱可以用于匹配站内已有账号。没有邮箱也可以创建账号。我们在回调中使用访问凭证读取这些资料，之后由官网
              Cookie 维持登录。你可在 <a href="https://discord.com/privacy">Discord 隐私政策</a>和{' '}
              <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">
                GitHub 隐私声明
              </a>
              查看平台如何处理授权数据。
            </p>
          </section>

          <section>
            <h2>Cookie、安全与服务提供方</h2>
            <p>
              我们使用 Cookie 维持登录，并处理 IP
              地址、浏览器或设备信息和登录事件，用于限制异常请求、保护账号及显示会话。退出官网会撤销本次登录。你也可以在{' '}
              <Link href="/account/security">账号安全</Link>查看和管理设备会话。
            </p>
            <p>
              Cloudflare 为官网提供站点运行、数据存储和网络防护。Google、Discord 和 GitHub
              提供可选的登录服务，腾讯 QQ
              提供可选的群和机器人服务。你选用对应功能时，相关服务会处理提供该功能所需的信息。上述服务可能通过位于不同国家或地区的设施处理请求。
            </p>
          </section>

          <section>
            <h2>保存期限与个人信息请求</h2>
            <p>
              账号信息按提供账号服务所需的时间保存。赛事资料和安全记录按办赛、处理争议、维护安全和履行法定义务所需的时间保存。我们根据资料用途决定保留期限。
            </p>
            <p>
              你可以在<Link href="/account">账号页</Link>
              查看和修改可编辑的资料。要查阅、复制、更正或删除其他个人信息，或申请注销账号、撤回同意，请通过{' '}
              <Link href="/about#join">官网公布的社团联系方式</Link>
              私聊负责人。说明你的账号和请求即可，请避免在公开群聊提交个人信息。为保护账号，我们可能需要核实身份。
            </p>
            <p>
              未满 14
              周岁的用户，请由监护人联系我们，在取得监护人同意后再提供个人信息。监护人也可以通过上述联系方式就儿童信息提出请求。
            </p>
          </section>
        </div>
      </div>
    </article>
  )
}
