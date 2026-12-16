# QBX private domain plan / QBX 私有域名计划

The private application lists seven proposed entry points at `#domains`. Selecting a service opens the named section on the current site. The operator must verify control of each name before enabling its DNS mapping. No registration or DNS record is included in this repository.

私有应用的 `#domains` 页面列出了七个规划中的入口。选择服务后，将在当前站点打开相应页面。启用 DNS 映射之前，运营者须确认各域名的控制权。本仓库不包含域名注册信息或实际 DNS 记录。

| Host / 主机名 | Service / 服务 | Entry / 入口 |
| --- | --- | --- |
| `qbxchain.org` | Official site / 官网 | `#home` |
| `explorer.qbxchain.org` | Web 0.5 live explorer / 网页 0.5 实时区块浏览器 | `#live` |
| `wallet.qbxchain.org` | Test wallet / 测试网钱包 | `#wallet` |
| `mine.qbxchain.org` | Manual test mining / 手动测试挖矿 | `#mining` |
| `docs.qbxchain.org` | Setup and verification / 安装与验证 | `#network/guide` |
| `testnet.qbxchain.org` | Private test network activity / 私有测试网动态 | `#network` |
| `qbx.network` | Read-only Core peer view / 核心节点只读视图 | `#network/peers` |

## Connection checklist

1. Confirm ownership and DNS access for `qbxchain.org` and `qbx.network`. The five names under `qbxchain.org` belong to its DNS zone. No third registration is needed for this plan.
2. Keep the existing site restricted to its owner. Confirm that the host supports this audience and the intended aliases. Stop if attaching a domain would widen access. Add only owned hostnames to the same site, one at a time. Use the actual verification and routing records supplied for that name. Keep unrelated DNS and mail records intact. Never put a fragment such as `#wallet` in DNS.
3. Verify each hostname's status, HTTPS certificate and access restriction. Check each landing page in English and Simplified Chinese. Check that the normal site URL still opens the live dashboard and explicit fragments still take priority. Keep pending names identified as planned until these checks pass. Avoid wildcard DNS.
4. The wallet uses local browser storage scoped to the current origin. A new hostname does not automatically inherit a previous wallet. Use only a disposable test wallet during checks. Do not copy keys into DNS, URLs or server configuration.
5. The infrastructure name opens a status page only. This plan does not publish P2P endpoints, control sockets or a public node. The Core 0.6 explorer on the hosted site reads offline snapshots. The local bundle can follow its own peers.
6. If verification fails, keep the current private address in use. Review only the affected records against the provider instructions. Record host, time, verification outcome and the private revision without including keys or verification tokens.

## 连接检查清单

1. 确认拥有 `qbxchain.org` 和 `qbx.network` 的所有权及 DNS 管理权限。其余五个名称都在 `qbxchain.org` 域名下，无需注册第三个域名。
2. 保留现有站点仅所有者可访问的设置，先确认托管服务支持所需的访问范围和别名。若需扩大访问范围，请停止。逐一将已拥有的主机名添加到同一站点，仅使用服务商为该名称提供的验证与解析记录。保留其他 DNS 和邮件记录。不要把 `#wallet` 等片段写入 DNS。
3. 检查每个域名的状态、HTTPS 证书和访问限制，分别用英文和简体中文验证入口。确认原站点仍默认打开实时面板，含片段的链接仍优先打开指定页面。验证完成之前保留“规划中”标记。避免使用泛域名解析。
4. 钱包使用按来源隔离的浏览器本地存储。新域名不会自动继承原钱包。验证时只使用临时测试钱包，不要将私钥写入 DNS、网址或服务器配置。
5. 基础设施域名仅打开状态页面。此方案不会开放点对点网络端口、控制套接字或公共节点。托管站点的核心 0.6 区块浏览器读取离线快照，本地组合包可以跟踪自身节点。
6. 如果验证失败，请继续使用原有私有地址，仅核对受影响的记录。记录主机名、时间、验证结果及私有版本，不要包含密钥或验证令牌。

[Browser storage / 浏览器存储](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)
