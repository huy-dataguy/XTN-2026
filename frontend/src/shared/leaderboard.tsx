import type { FundraisingGroup, FundraisingMember } from "./types";
import { Badge, Icon, initials, money } from "./ui";

export function rankLabel(rank: number | null) {
  return rank == null ? "—" : rank;
}

export function rankTone(rank: number | null) {
  if (rank === 1) return "gold";
  if (rank === 2) return "silver";
  if (rank === 3) return "bronze";
  return "";
}

export function kpiTone(achievement: number | null, complete: boolean) {
  if (!complete) return "amber" as const;
  if (achievement == null) return "gray" as const;
  return achievement >= 100 ? ("green" as const) : ("amber" as const);
}

export function kpiLabel(achievement: number | null, complete: boolean) {
  if (!complete) return "Chưa chốt";
  if (achievement == null) return "Chưa đủ KPI";
  return `${achievement.toFixed(1)}%`;
}

export function barWidth(value: number, max: number) {
  if (value <= 0 || max <= 0) return 0;
  return Math.max(3, Math.round((value / max) * 100));
}

export function ParticipationRing({
  value,
  total,
  label,
}: {
  value: number;
  total: number;
  label: string;
}) {
  const ratio = total > 0 ? Math.min(1, value / total) : 0;
  const circumference = 2 * Math.PI * 15;
  return (
    <div className="participation">
      <svg
        viewBox="0 0 40 40"
        role="img"
        aria-label={`${value}/${total} ${label}`}
      >
        <circle className="ring-track" cx="20" cy="20" r="15" />
        {ratio > 0 && (
          <circle
            className="ring-value"
            cx="20"
            cy="20"
            r="15"
            strokeDasharray={`${circumference * ratio} ${circumference}`}
            transform="rotate(-90 20 20)"
          />
        )}
      </svg>
      <span className="participation-copy">
        <strong>
          {value}
          <span>/{total}</span>
        </strong>
        <small>{label}</small>
      </span>
    </div>
  );
}

export function GroupPodiumCard({
  group,
  place,
  max,
  mine,
  showProfit = false,
  expanded = false,
  onSelect,
}: {
  group: FundraisingGroup;
  place: number;
  max: number;
  mine: boolean;
  showProfit?: boolean;
  expanded?: boolean;
  onSelect?: () => void;
}) {
  return (
    <article
      className={`podium-card group-podium place-${place} ${mine ? "is-mine" : ""} ${
        onSelect ? "is-clickable" : ""
      } ${expanded ? "is-open" : ""}`}
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      aria-expanded={onSelect ? expanded : undefined}
      title={onSelect ? "Bấm để xem thành viên trong ban" : undefined}
      onClick={onSelect}
      onKeyDown={
        onSelect
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect();
              }
            }
          : undefined
      }
    >
      <div className="podium-head">
        <span className="podium-medal">{group.rank ?? place}</span>
        <span className="podium-kicker">
          {group.rank === 1 ? (
            <>
              <Icon name="trophy" size={12} /> Dẫn đầu
            </>
          ) : (
            `Hạng ${group.rank ?? place}`
          )}
        </span>
        {mine && <span className="you">Bạn</span>}
      </div>
      <strong className="podium-name">{group.group}</strong>
      <span className="podium-value">{money(group.revenue)}</span>
      <span className="podium-bar" aria-hidden="true">
        <i style={{ width: `${barWidth(group.revenue, max)}%` }} />
      </span>
      <span className="podium-meta">
        {group.memberCount} thành viên · {group.participatingMembers} có phát
        sinh
        {onSelect && (
          <span className="group-toggle-hint">
            {" "}
            · {expanded ? "Thu gọn" : "Xem thành viên"}
          </span>
        )}
      </span>
      <div className="podium-foot">
        {showProfit && <span>Lãi {money(group.contribution)}</span>}
        <Badge tone={kpiTone(group.achievement, group.complete)}>
          {kpiLabel(group.achievement, group.complete)}
        </Badge>
      </div>
    </article>
  );
}

export function GroupRankRow({
  group,
  max,
  mine,
  showProfit = false,
  expanded = false,
  onSelect,
}: {
  group: FundraisingGroup;
  max: number;
  mine: boolean;
  showProfit?: boolean;
  expanded?: boolean;
  onSelect?: () => void;
}) {
  const idle = group.rank == null;
  return (
    <div
      className={`rank-row group-rank-row ${mine ? "is-mine" : ""} ${idle ? "is-idle" : ""} ${
        onSelect ? "is-clickable" : ""
      } ${expanded ? "is-open" : ""}`}
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      aria-expanded={onSelect ? expanded : undefined}
      title={onSelect ? "Bấm để xem thành viên trong ban" : undefined}
      onClick={onSelect}
      onKeyDown={
        onSelect
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect();
              }
            }
          : undefined
      }
    >
      <span className={`rank-chip ${rankTone(group.rank)}`}>
        {rankLabel(group.rank)}
      </span>
      <div className="rank-copy">
        <strong>
          {group.group}
          {mine && <span className="you">Bạn</span>}
        </strong>
        <small>
          {group.memberCount} thành viên · {group.participatingMembers} có phát
          sinh
          {group.missingTargets > 0
            ? ` · ${group.missingTargets} lượt thiếu KPI`
            : ""}
          {onSelect && (
            <span className="group-toggle-hint">
              {" "}
              · {expanded ? "Thu gọn" : "Xem thành viên"}
            </span>
          )}
        </small>
      </div>
      <span className="rank-bar" aria-hidden="true">
        <i style={{ width: `${barWidth(group.revenue, max)}%` }} />
      </span>
      <div className="rank-money">
        <strong>{money(group.revenue)}</strong>
        {showProfit && <small>Lãi {money(group.contribution)}</small>}
      </div>
      {idle ? (
        <Badge tone="gray">Chưa phát sinh</Badge>
      ) : (
        <Badge tone={kpiTone(group.achievement, group.complete)}>
          {kpiLabel(group.achievement, group.complete)}
        </Badge>
      )}
    </div>
  );
}

export function MemberPodiumCard({
  member,
  place,
  selfId,
  maxRevenue,
  onSelect,
}: {
  member: FundraisingMember;
  place: number;
  selfId: string;
  maxRevenue: number;
  onSelect?: () => void;
}) {
  return (
    <article
      className={`podium-card member-podium place-${place} ${
        member.memberId === selfId ? "is-mine" : ""
      } ${onSelect ? "is-clickable" : ""}`}
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      title={onSelect ? "Bấm để xem chi tiết đơn" : undefined}
      onClick={onSelect}
      onKeyDown={
        onSelect
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect();
              }
            }
          : undefined
      }
    >
      <div className="podium-head">
        <span className={`podium-avatar ${rankTone(member.rank)}`}>
          {initials(member.memberName)}
        </span>
        <span className="podium-medal">{member.rank ?? place}</span>
        {member.memberId === selfId && <span className="you">Bạn</span>}
      </div>
      <strong className="podium-name">{member.memberName}</strong>
      <small className="podium-group">
        {member.group}
        {member.groupChanged ? " · đổi ban trong giai đoạn" : ""}
        {onSelect && <span className="group-toggle-hint"> · Xem đơn</span>}
      </small>
      <span className="podium-value">{money(member.revenue)}</span>
      <span className="podium-bar" aria-hidden="true">
        <i style={{ width: `${barWidth(member.revenue, maxRevenue)}%` }} />
      </span>
      <div className="podium-foot">
        <span>{member.sold} sản phẩm</span>
        <Badge tone={kpiTone(member.achievement, member.complete)}>
          {kpiLabel(member.achievement, member.complete)}
        </Badge>
      </div>
    </article>
  );
}

export function MemberRankRow({
  member,
  selfId,
  view,
  maxRevenue,
  idle = false,
  showProfit = false,
  onSelect,
}: {
  member: FundraisingMember;
  selfId: string;
  view: "week" | "phase";
  maxRevenue: number;
  idle?: boolean;
  showProfit?: boolean;
  onSelect?: () => void;
}) {
  return (
    <div
      className={`rank-row member-rank-row ${
        member.memberId === selfId ? "is-self" : ""
      } ${idle ? "is-idle" : ""} ${onSelect ? "is-clickable" : ""}`}
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      title={onSelect ? "Bấm để xem chi tiết đơn" : undefined}
      onClick={onSelect}
      onKeyDown={
        onSelect
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect();
              }
            }
          : undefined
      }
    >
      <span className={`rank-chip ${rankTone(member.rank)}`}>
        {rankLabel(member.rank)}
      </span>
      <span className={`rank-avatar ${rankTone(member.rank)}`}>
        {initials(member.memberName)}
        <span className="rank-avatar-rank">{rankLabel(member.rank)}</span>
      </span>
      <div className="rank-copy">
        <strong>
          {member.memberName}
          {member.memberId === selfId && <span className="you">Bạn</span>}
        </strong>
        <small>
          {member.group}
          {member.groupChanged ? " · đổi ban trong giai đoạn" : ""}
          {view === "phase"
            ? ` · ${member.activeWeeks}/${member.eligibleWeeks} tuần có phát sinh`
            : ""}
          {onSelect && <span className="group-toggle-hint"> · Xem đơn</span>}
        </small>
      </div>
      <span className="rank-bar" aria-hidden="true">
        <i style={{ width: `${barWidth(member.revenue, maxRevenue)}%` }} />
      </span>
      <div className="rank-money">
        <strong>{money(member.revenue)}</strong>
        <small>
          {member.sold} sản phẩm
          {showProfit ? ` · lãi ${money(member.contribution)}` : ""}
        </small>
      </div>
      {idle ? (
        <Badge tone="gray">Chưa phát sinh</Badge>
      ) : (
        <Badge tone={kpiTone(member.achievement, member.complete)}>
          {kpiLabel(member.achievement, member.complete)}
        </Badge>
      )}
    </div>
  );
}

export function RosterCard({
  member,
  selfId,
}: {
  member: FundraisingMember;
  selfId: string;
}) {
  return (
    <div
      className={`roster-card ${member.memberId === selfId ? "is-self" : ""}`}
    >
      <span className="avatar roster-avatar">
        {initials(member.memberName)}
      </span>
      <div className="roster-copy">
        <strong>
          {member.memberName}
          {member.memberId === selfId && <span className="you">Bạn</span>}
        </strong>
        <small>{member.group}</small>
      </div>
    </div>
  );
}
