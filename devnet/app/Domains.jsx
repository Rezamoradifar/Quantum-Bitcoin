"use client";
import {
  BookOpen,
  Boxes,
  ChartNoAxesCombined,
  House,
  Network,
  Pickaxe,
  Wallet,
  Clock3,
} from "lucide-react";
import { services } from "../core/domains.mjs";

export function Domains({ t, standalone = false }) {
  const labels = {
    home: [
      House,
      t("Official site", "官方网站"),
      t("About Quantum Bitcoin", "了解量子比特币"),
    ],
    explorer: [
      ChartNoAxesCombined,
      t("Live explorer", "实时区块浏览器"),
      t("Blocks and transfers", "区块和转账"),
    ],
    wallet: [
      Wallet,
      t("Wallet", "钱包"),
      t("Manage test QBX", "管理测试币 QBX"),
    ],
    mining: [
      Pickaxe,
      t("Mining", "挖矿"),
      t("Mine a test block", "手动挖出一个测试区块"),
    ],
    docs: [
      BookOpen,
      t("Documentation", "文档"),
      t("Setup and verification", "安装与验证"),
    ],
    testnet: [Boxes, t("Testnet", "测试网"), t("Network activity", "网络动态")],
    infrastructure: [
      Network,
      t("Infrastructure", "网络基础设施"),
      t("Core peer status", "核心节点状态"),
    ],
  };
  const Heading = standalone ? "h1" : "h2";
  return (
    <section className="qbx-domains" aria-labelledby="domain-title">
      <div className="qd-title">
        <Heading id="domain-title">{t("QBX domains", "QBX 域名")}</Heading>
        <span>
          <Clock3 size={15} aria-hidden="true" />
          {t("Planned", "规划中")}
        </span>
      </div>
      <p>
        {t(
          "These domains are awaiting verification. Each link opens the service here on the private testnet.",
          "以下域名尚待验证。点击任一链接，即可在当前私有测试网内打开相应服务。",
        )}
      </p>
      <ul className="qd-list">
        {services.map(({ key, host, route }) => {
          const [Icon, label, description] = labels[key];
          return (
            <li key={key}>
              <a
                href={"#" + route}
                onClick={() => {
                  if (window.location.hash === "#" + route)
                    window.scrollTo(0, 0);
                }}
              >
                <span className="qd-icon">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <strong>{label}</strong>
                <bdi dir="ltr">{host}</bdi>
                <span className="qd-info">{description}</span>
              </a>
            </li>
          );
        })}
      </ul>
      <p className="qd-note">
        {t(
          "The wallet stays on this site. The infrastructure link shows peer status only.",
          "钱包数据保留在当前网站。网络基础设施链接仅显示节点状态。",
        )}
      </p>
    </section>
  );
}
