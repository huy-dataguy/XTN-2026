import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../shared/api";
import type {
  Fundraising,
  FundraisingGroup,
  FundraisingMember,
  KpiOverview,
  KpiPhase,
  User,
} from "../shared/types";
import {
  Badge,
  ErrorNotice,
  Icon,
  Segmented,
  StatCard,
  addDays,
  initials,
  money,
  monday,
  weekRange,
} from "../shared/ui";

const FALLBACK_GROUP = "Chưa phân nhóm";
const MAX_PHASE_WEEKS = 52;
const PUBLIC_USER: User = {
  id: "",
  username: "public",
  name: "Khách",
  role: "DISTRIBUTOR",
  active: true,
};

function normalizeWeek(value: string) {
  return monday(new Date(`${value}T00:00:00+07:00`));
}

function isDateValue(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function rankLabel(rank: number | null) {
  return rank == null ? "—" : rank;
}

function rankTone(rank: number | null) {
  if (rank === 1) return "gold";
  if (rank === 2) return "silver";
  if (rank === 3) return "bronze";
  return "";
}

function kpiTone(achievement: number | null, complete: boolean) {
  if (!complete) return "amber" as const;
  if (achievement == null) return "gray" as const;
  return achievement >= 100 ? ("green" as const) : ("amber" as const);
}

function kpiLabel(achievement: number | null, complete: boolean) {
  if (!complete) return "Chưa chốt";
  if (achievement == null) return "Chưa đủ KPI";
  return `${achievement.toFixed(1)}%`;
}

function barWidth(value: number, max: number) {
  if (value <= 0 || max <= 0) return 0;
  return Math.max(3, Math.round((value / max) * 100));
}

function ParticipationRing({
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

function GroupPodiumCard({
  group,
  place,
  max,
  mine,
}: {
  group: FundraisingGroup;
  place: number;
  max: number;
  mine: boolean;
}) {
  return (
    <article
      className={`podium-card group-podium place-${place} ${mine ? "is-mine" : ""}`}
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
      </span>
      <div className="podium-foot">
        <span>Lãi {money(group.contribution)}</span>
        <Badge tone={kpiTone(group.achievement, group.complete)}>
          {kpiLabel(group.achievement, group.complete)}
        </Badge>
      </div>
    </article>
  );
}

function GroupRankRow({
  group,
  max,
  mine,
}: {
  group: FundraisingGroup;
  max: number;
  mine: boolean;
}) {
  const idle = group.rank == null;
  return (
    <div
      className={`rank-row group-rank-row ${mine ? "is-mine" : ""} ${idle ? "is-idle" : ""}`}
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
        </small>
      </div>
      <span className="rank-bar" aria-hidden="true">
        <i style={{ width: `${barWidth(group.revenue, max)}%` }} />
      </span>
      <div className="rank-money">
        <strong>{money(group.revenue)}</strong>
        <small>Lãi {money(group.contribution)}</small>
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

function GroupBoard({
  groups,
  myGroup,
  periodLabel,
}: {
  groups: FundraisingGroup[];
  myGroup: string;
  periodLabel: string;
}) {
  const max = groups.reduce(
    (value, group) => Math.max(value, group.revenue),
    0,
  );
  const ranked = groups.filter((group) => group.rank != null);
  const podium = ranked.slice(0, 3);
  const podiumNames = new Set(podium.map((group) => group.group));
  const rest = groups.filter((group) => !podiumNames.has(group.group));
  const totalMembers = groups.reduce(
    (sum, group) => sum + group.memberCount,
    0,
  );
  const activeMembers = groups.reduce(
    (sum, group) => sum + group.participatingMembers,
    0,
  );

  return (
    <section className="panel leaderboard-panel">
      <div className="leaderboard-head">
        <div>
          <span className="eyebrow">Thi đua tập thể</span>
          <h2>Xếp hạng ban</h2>
          <small>
            {periodLabel} · {groups.length} ban · xếp theo doanh thu
          </small>
        </div>
        <ParticipationRing
          value={activeMembers}
          total={totalMembers}
          label="thành viên có phát sinh"
        />
      </div>

      {podium.length > 0 ? (
        <>
          <div
            className={`podium ${
              podium.length === 1
                ? "is-single"
                : podium.length === 2
                  ? "is-pair"
                  : ""
            }`}
          >
            {podium.map((group, index) => (
              <GroupPodiumCard
                key={group.group}
                group={group}
                place={index + 1}
                max={max}
                mine={group.group === myGroup}
              />
            ))}
          </div>
          {rest.length > 0 && (
            <div className="rank-chart">
              {rest.map((group) => (
                <GroupRankRow
                  key={group.group}
                  group={group}
                  max={max}
                  mine={group.group === myGroup}
                />
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="standby">
          <div className="standby-copy">
            <span className="standby-icon">
              <Icon name="trophy" size={22} />
            </span>
            <div>
              <strong>Chưa có phát sinh trong phạm vi này</strong>
              <p>Bảng xếp hạng sẽ cập nhật ngay khi báo cáo được duyệt.</p>
            </div>
          </div>
          <div className="group-roster">
            {groups.map((group) => (
              <div className="group-roster-card" key={group.group}>
                <span className="group-dot" aria-hidden="true" />
                <strong>{group.group}</strong>
                <small>{group.memberCount} thành viên</small>
              </div>
            ))}
          </div>
        </div>
      )}
      {!groups.length && (
        <p className="muted">Chưa có kết quả trong phạm vi này.</p>
      )}
    </section>
  );
}

function MemberPodiumCard({
  member,
  place,
  selfId,
  maxRevenue,
}: {
  member: FundraisingMember;
  place: number;
  selfId: string;
  maxRevenue: number;
}) {
  return (
    <article
      className={`podium-card member-podium place-${place} ${
        member.memberId === selfId ? "is-mine" : ""
      }`}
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

function MemberRankRow({
  member,
  selfId,
  view,
  maxRevenue,
  idle = false,
}: {
  member: FundraisingMember;
  selfId: string;
  view: "week" | "phase";
  maxRevenue: number;
  idle?: boolean;
}) {
  return (
    <div
      className={`rank-row member-rank-row ${
        member.memberId === selfId ? "is-self" : ""
      } ${idle ? "is-idle" : ""}`}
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
        </small>
      </div>
      <span className="rank-bar" aria-hidden="true">
        <i style={{ width: `${barWidth(member.revenue, maxRevenue)}%` }} />
      </span>
      <div className="rank-money">
        <strong>{money(member.revenue)}</strong>
        <small>
          {member.sold} sản phẩm · lãi {money(member.contribution)}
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

function RosterCard({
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

function MemberBoard({
  members,
  selfId,
  view,
  periodLabel,
}: {
  members: FundraisingMember[];
  selfId: string;
  view: "week" | "phase";
  periodLabel: string;
}) {
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState("ALL");
  const [expanded, setExpanded] = useState(false);
  const maxRevenue = members.reduce(
    (max, member) => Math.max(max, member.revenue),
    0,
  );
  const groupOptions = useMemo(
    () =>
      [...new Set(members.map((member) => member.group))].sort((a, b) =>
        a.localeCompare(b, "vi"),
      ),
    [members],
  );
  const term = search.trim().toLowerCase();
  const filtering = term.length > 0 || groupFilter !== "ALL";
  const filteredMembers = useMemo(
    () =>
      members.filter(
        (member) =>
          (groupFilter === "ALL" || member.group === groupFilter) &&
          (!term ||
            member.memberName.toLowerCase().includes(term) ||
            member.group.toLowerCase().includes(term)),
      ),
    [members, groupFilter, term],
  );
  const ranked = filteredMembers.filter((member) => member.rank != null);
  const unranked = filteredMembers.filter((member) => member.rank == null);
  const podium = filtering ? [] : ranked.slice(0, 3);
  const podiumIds = new Set(podium.map((member) => member.memberId));
  const restRanked = ranked.filter(
    (member) => !podiumIds.has(member.memberId),
  );
  const visibleRanked =
    filtering || expanded ? restRanked : restRanked.slice(0, 9);
  const visibleRoster =
    filtering || expanded ? unranked : unranked.slice(0, 12);
  const activeMembers = members.filter((member) => member.revenue > 0).length;
  const hiddenRanked = restRanked.length - visibleRanked.length;
  const showRankedToggle = !filtering && restRanked.length > 9;
  const showRosterToggle =
    !filtering && ranked.length === 0 && filteredMembers.length > 12;

  const reset = () => {
    setSearch("");
    setGroupFilter("ALL");
    setExpanded(false);
  };

  return (
    <section className="panel leaderboard-panel">
      <div className="leaderboard-head">
        <div>
          <span className="eyebrow">Thi đua cá nhân</span>
          <h2>Bảng xếp hạng cá nhân</h2>
          <small>
            {periodLabel} ·{" "}
            {filtering
              ? `${filteredMembers.length}/${members.length}`
              : members.length}{" "}
            thành viên · xếp theo doanh thu
          </small>
        </div>
        <ParticipationRing
          value={activeMembers}
          total={members.length}
          label="có phát sinh"
        />
      </div>

      <div className="toolbar leader-toolbar">
        <div className="toolbar-filters">
          {groupOptions.length > 0 && (
            <select
              className="toolbar-select"
              value={groupFilter}
              onChange={(event) => setGroupFilter(event.target.value)}
              aria-label="Lọc theo ban"
            >
              <option value="ALL">Tất cả ban</option>
              {groupOptions.map((group) => (
                <option key={group} value={group}>
                  {group}
                </option>
              ))}
            </select>
          )}
          <label className="search-box compact leader-search">
            <Icon name="search" size={15} />
            <input
              placeholder="Tìm tên hoặc ban"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Tìm thành viên"
            />
          </label>
        </div>
        {filtering && (
          <button type="button" className="btn sm ghost" onClick={reset}>
            Xóa lọc
          </button>
        )}
      </div>

      {podium.length > 0 && (
        <div
          className={`podium ${
            podium.length === 1
              ? "is-single"
              : podium.length === 2
                ? "is-pair"
                : ""
          }`}
        >
          {podium.map((member, index) => (
            <MemberPodiumCard
              key={member.memberId}
              member={member}
              place={index + 1}
              selfId={selfId}
              maxRevenue={maxRevenue}
            />
          ))}
        </div>
      )}

      {visibleRanked.length > 0 && (
        <div className="rank-chart">
          {visibleRanked.map((member) => (
            <MemberRankRow
              key={member.memberId}
              member={member}
              selfId={selfId}
              view={view}
              maxRevenue={maxRevenue}
            />
          ))}
        </div>
      )}

      {ranked.length === 0 && filteredMembers.length > 0 && (
        <>
          <div className="standby compact">
            <div className="standby-copy">
              <span className="standby-icon">
                <Icon name="trophy" size={20} />
              </span>
              <div>
                <strong>Chưa có phát sinh trong phạm vi này</strong>
                <p>
                  Danh sách bên dưới sẽ được xếp hạng khi có báo cáo được duyệt.
                </p>
              </div>
            </div>
          </div>
          <div className="roster-grid">
            {visibleRoster.map((member) => (
              <RosterCard
                key={member.memberId}
                member={member}
                selfId={selfId}
              />
            ))}
          </div>
        </>
      )}

      {filtering && unranked.length > 0 && ranked.length > 0 && (
        <>
          <p className="rank-divider">Chưa có phát sinh</p>
          {unranked.map((member) => (
            <MemberRankRow
              key={member.memberId}
              member={member}
              selfId={selfId}
              view={view}
              maxRevenue={maxRevenue}
              idle
            />
          ))}
        </>
      )}

      {showRankedToggle && (
        <button
          type="button"
          className="btn sm ghost show-all"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded
            ? "Thu gọn"
            : `Xem thêm ${hiddenRanked} thành viên`}
        </button>
      )}

      {!filtering && ranked.length > 0 && unranked.length > 0 && (
        <details className="roster-disclosure">
          <summary>
            <span>{unranked.length} thành viên chưa có phát sinh</span>
            <Icon name="down" size={15} />
          </summary>
          <div className="roster-grid">
            {unranked.map((member) => (
              <RosterCard
                key={member.memberId}
                member={member}
                selfId={selfId}
              />
            ))}
          </div>
        </details>
      )}

      {showRosterToggle && (
        <button
          type="button"
          className="btn sm ghost show-all"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded
            ? "Thu gọn"
            : `Xem tất cả ${filteredMembers.length} thành viên`}
        </button>
      )}

      {filteredMembers.length === 0 && (
        <p className="muted">Không có thành viên phù hợp.</p>
      )}
    </section>
  );
}

export default function Fundraising({
  user = PUBLIC_USER,
  publicView = false,
}: {
  user?: User;
  publicView?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "phase" ? "phase" : "week";
  const fromParam = params.get("from");
  const toParam = params.get("to");
  const from = fromParam ? normalizeWeek(fromParam) : monday();
  const to = view === "week" ? from : toParam ? normalizeWeek(toParam) : from;
  const current = monday();
  const [copied, setCopied] = useState(false);

  const query = useQuery({
    queryKey: ["fundraising", publicView ? "public" : "private", from, to],
    queryFn: () =>
      api<Fundraising>(
        publicView
          ? `/public/fundraising?from=${from}&to=${to}`
          : `/analytics/fundraising?from=${from}&to=${to}`,
      ),
  });
  const kpiQuery = useQuery({
    queryKey: ["kpi", from, to],
    queryFn: () => api<KpiOverview>(`/kpi?from=${from}&to=${to}`),
    enabled: view === "phase" && !publicView,
  });

  const data = query.data;
  const totals = data?.totals;
  const groups = useMemo(() => data?.groups || [], [data]);
  const members = useMemo(() => data?.members || [], [data]);
  const self = members.find((member) => member.memberId === user.id);
  const myGroupName =
    self?.group ||
    (user.role === "DISTRIBUTOR" ? user.group : "") ||
    FALLBACK_GROUP;
  const myGroup = groups.find((group) => group.group === myGroupName);

  const phaseWindow = () => {
    const first = data?.coverage.firstPeriodId || from;
    const last = data?.coverage.lastPeriodId || to;
    if (first > last) return { first, last: first };
    const earliest = addDays(last, -(MAX_PHASE_WEEKS * 7 - 7));
    return { first: first < earliest ? earliest : first, last };
  };
  const allData = phaseWindow();
  const clamped = !!data?.coverage.firstPeriodId
    ? data.coverage.firstPeriodId < allData.first
    : false;
  const isAllData = from === allData.first && to === allData.last;
  const phaseOptions = (kpiQuery.data?.phases || [])
    .filter((phase) => phase.startPeriod <= current)
    .sort((a, b) => a.startPeriod.localeCompare(b.startPeriod));
  const selectedPhase = isAllData
    ? undefined
    : phaseOptions.find((phase) => {
        const end = phase.endPeriod > current ? current : phase.endPeriod;
        return phase.startPeriod === from && end === to;
      });
  const selfIndex = members.findIndex((member) => member.memberId === user.id);
  const aboveSelf = selfIndex > 0 ? members[selfIndex - 1] : null;
  const groupIndex = groups.findIndex((group) => group.group === myGroupName);
  const aboveGroup = groupIndex > 0 ? groups[groupIndex - 1] : null;
  const selfGap =
    self && aboveSelf && aboveSelf.revenue > (self.revenue || 0)
      ? aboveSelf.revenue - self.revenue
      : null;
  const groupGap =
    myGroup && aboveGroup && aboveGroup.revenue > myGroup.revenue
      ? aboveGroup.revenue - myGroup.revenue
      : null;

  const setScope = (next: {
    view?: "week" | "phase";
    from?: string;
    to?: string;
  }) => {
    const nextView = next.view ?? view;
    const nextFrom = next.from ?? from;
    const nextTo = nextView === "week" ? nextFrom : next.to ?? to;
    setParams((previous) => {
      previous.set("view", nextView);
      previous.set("from", nextFrom);
      previous.set("to", nextTo);
      return previous;
    });
  };
  const switchView = (next: "week" | "phase") => {
    if (next === view) return;
    if (next === "week") {
      setScope({ view: "week", from });
      return;
    }
    setScope({
      view: "phase",
      from: allData.first,
      to: allData.last,
    });
  };
  const chooseAll = () =>
    setScope({ view: "phase", from: allData.first, to: allData.last });
  const choosePhase = (phase: KpiPhase) => {
    const end = phase.endPeriod > current ? current : phase.endPeriod;
    if (phase.startPeriod > end) return;
    setScope({ view: "phase", from: phase.startPeriod, to: end });
  };
  const shiftWeek = (direction: number) =>
    setScope({ view: "week", from: addDays(from, direction * 7) });
  const changeWeek = (value: string) => {
    if (!isDateValue(value)) return;
    setScope({ view: "week", from: normalizeWeek(value) });
  };
  const changePhaseFrom = (value: string) => {
    if (!isDateValue(value)) return;
    const next = normalizeWeek(value);
    setScope({ view: "phase", from: next, to: next > to ? next : to });
  };
  const changePhaseTo = (value: string) => {
    if (!isDateValue(value)) return;
    const next = normalizeWeek(value);
    setScope({ view: "phase", from: next < from ? next : from, to: next });
  };
  const copyPublicLink = async () => {
    const url = `${window.location.origin}/live?view=${view}&from=${from}&to=${to}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt("Sao chép liên kết công khai", url);
    }
  };

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{publicView ? "Bảng xếp hạng thi đua" : "Thi đua gây quỹ"}</h1>
          <p>
            {view === "week"
              ? `Tuần ${from} · ${weekRange(from, to)}`
              : `Giai đoạn ${weekRange(from, to)}`}
            {data?.provisional ? " · Số liệu tạm thời" : ""}
            {publicView ? " · Chỉ đọc" : ""}
          </p>
        </div>
        <div className="page-actions fundraise-tools">
          {!publicView && (
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => void copyPublicLink()}
            >
              <Icon name="link" size={15} />
              {copied ? "Đã chép link" : "Link công khai"}
            </button>
          )}
          <Segmented
            value={view}
            onChange={switchView}
            items={[
              { value: "week", label: "Theo tuần" },
              { value: "phase", label: "Toàn giai đoạn" },
            ]}
          />
          <div className="week-picker">
            {view === "week" ? (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => shiftWeek(-1)}
                  aria-label="Tuần trước"
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
                <input
                  type="date"
                  aria-label="Chọn tuần"
                  value={from}
                  onChange={(event) => changeWeek(event.target.value)}
                />
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => shiftWeek(1)}
                  aria-label="Tuần sau"
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </button>
                {from !== current && (
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => setScope({ view: "week", from: current })}
                  >
                    Tuần này
                  </button>
                )}
              </>
            ) : (
              <>
                <input
                  type="date"
                  aria-label="Từ tuần"
                  value={from}
                  onChange={(event) => changePhaseFrom(event.target.value)}
                />
                <span className="range-dash">–</span>
                <input
                  type="date"
                  aria-label="Đến tuần"
                  min={from}
                  value={to}
                  onChange={(event) => changePhaseTo(event.target.value)}
                />
              </>
            )}
          </div>
        </div>
      </header>

      {view === "phase" && (
        <div className="chip-row">
          <button
            type="button"
            className={`chip ${isAllData ? "active" : ""}`}
            onClick={chooseAll}
          >
            Toàn bộ dữ liệu
          </button>
          {phaseOptions.map((phase) => {
            const end = phase.endPeriod > current ? current : phase.endPeriod;
            return (
              <button
                type="button"
                key={phase.id}
                className={`chip ${selectedPhase?.id === phase.id ? "active" : ""}`}
                onClick={() => choosePhase(phase)}
                title={phase.reason}
              >
                {weekRange(phase.startPeriod, end)}
              </button>
            );
          })}
        </div>
      )}

      {query.isPending && (
        <p className="loading" role="status">
          Đang tải kết quả thi đua…
        </p>
      )}
      {query.error && (
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      )}
      {data && totals && (
        <>
          {clamped && (
            <div className="notice">
              Giai đoạn dài hơn {MAX_PHASE_WEEKS} tuần; đang hiển thị{" "}
              {MAX_PHASE_WEEKS} tuần gần nhất.
            </div>
          )}
          {data.provisional && (
            <div className="notice">
              Có tuần đang mở hoặc thành viên chưa chốt; kết quả có thể thay
              đổi sau khi báo cáo được duyệt.
            </div>
          )}

          <div className="stat-grid">
            <StatCard
              label="Doanh thu gây quỹ"
              value={money(totals.revenue)}
              icon="finance"
            />
            <StatCard
              label="Đã bán"
              value={`${totals.sold} sản phẩm`}
              icon="inventory"
              tone="blue"
            />
            <StatCard
              label="Lãi đóng góp"
              value={money(totals.contribution)}
              hint="Doanh thu trừ giá vốn hàng bán, hàng hư và hàng tặng. Chưa trừ hoa hồng và chi phí vận hành."
              icon="wallet-in"
            />
            <StatCard
              label="Hoàn thành KPI"
              value={kpiLabel(totals.achievement, !totals.incompleteMembers)}
              hint={`${totals.completeMembers}/${totals.eligibleMembers} thành viên đã chốt.`}
              icon="tasks"
              tone="amber"
            />
          </div>

          {!publicView && (
            <section className="panel week-status">
              <div>
                <span className="eyebrow">BAN CỦA BẠN</span>
                <h2>
                  {myGroupName}
                  {myGroup
                    ? myGroup.rank != null
                      ? ` · hạng ${myGroup.rank}/${groups.length}`
                      : " · chưa có hạng"
                    : ""}
                </h2>
                <p className="muted">
                  {myGroup
                    ? myGroup.rank == null
                      ? "Ban của bạn chưa có phát sinh được duyệt trong phạm vi này."
                      : groupGap == null
                        ? myGroup.rank === 1
                          ? "Ban của bạn đang dẫn đầu bảng xếp hạng."
                          : "Ban của bạn đang trong nhóm dẫn đầu."
                        : `Còn ${money(groupGap)} để vượt ${aboveGroup?.group ?? "ban trên"}.`
                    : "Ban của bạn chưa có thành viên nào phát sinh trong phạm vi này."}
                </p>
                <p className="muted">
                  {self == null
                    ? "Bạn chưa có dữ liệu trong phạm vi này."
                    : self.rank == null
                      ? "Bạn chưa có phát sinh được duyệt trong phạm vi này."
                      : self.rank === 1
                        ? "Bạn đang dẫn đầu bảng xếp hạng cá nhân."
                        : selfGap != null
                          ? `Còn ${money(selfGap)} để vượt ${aboveSelf?.memberName ?? "người phía trên"}.`
                          : "Bạn đang trong nhóm dẫn đầu bảng cá nhân."}
                </p>
                <div className="week-metrics">
                  <span>
                    <strong>{rankLabel(myGroup?.rank ?? null)}</strong> hạng ban
                  </span>
                  <span>
                    <strong>{rankLabel(self?.rank ?? null)}</strong> hạng cá
                    nhân
                  </span>
                  <span>
                    <strong>{money(self?.revenue ?? 0)}</strong> doanh thu
                  </span>
                  <span>
                    <strong>
                      {self ? kpiLabel(self.achievement, self.complete) : "—"}
                    </strong>{" "}
                    KPI
                  </span>
                </div>
              </div>
            </section>
          )}

          {view === "phase" && data.weeks.length > 1 && (
            <section className="panel">
              <div className="section-head">
                <h2>Kết quả từng tuần</h2>
                <small>
                  {data.weeks.length} tuần · xếp hạng ban trong tuần
                </small>
              </div>
              <div
                className="table-wrap"
                tabIndex={0}
                role="region"
                aria-label="Kết quả gây quỹ từng tuần"
              >
                <table>
                  <thead>
                    <tr>
                      <th>Tuần</th>
                      <th>Doanh thu</th>
                      <th>Lãi đóng góp</th>
                      <th>Đã bán</th>
                      <th>Ban dẫn đầu</th>
                      <th>Thành viên</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.weeks.map((week) => {
                      const topGroup = week.groups.find(
                        (group) => group.rank === 1,
                      );
                      return (
                        <tr key={week.periodId}>
                          <td>
                            <strong>{week.periodId}</strong>
                            <small>
                              <Badge
                                tone={
                                  week.status === "CLOSED" ? "gray" : "amber"
                                }
                              >
                                {week.status === "CLOSED"
                                  ? "Đã khóa"
                                  : "Đang mở"}
                              </Badge>
                            </small>
                          </td>
                          <td>{money(week.totals.revenue)}</td>
                          <td>{money(week.totals.contribution)}</td>
                          <td>{week.totals.sold} sản phẩm</td>
                          <td>
                            {topGroup ? topGroup.group : "—"}
                            {topGroup && (
                              <small>{money(topGroup.revenue)}</small>
                            )}
                          </td>
                          <td>
                            {week.totals.participatingMembers}/
                            {week.totals.eligibleMembers} có phát sinh
                            {week.totals.incompleteMembers > 0 && (
                              <small>
                                {week.totals.incompleteMembers} chưa chốt
                              </small>
                            )}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn sm ghost"
                              onClick={() =>
                                setScope({
                                  view: "week",
                                  from: week.periodId,
                                })
                              }
                            >
                              Xem tuần
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <GroupBoard
            groups={groups}
            myGroup={myGroupName}
            periodLabel={
              view === "week" ? `Tuần ${from}` : "Toàn giai đoạn"
            }
          />

          <MemberBoard
            members={members}
            selfId={user.id}
            view={view}
            periodLabel={view === "week" ? `Tuần ${from}` : "Toàn giai đoạn"}
          />

          <p className="fine-print">
            Chỉ tính báo cáo đã duyệt. Xếp hạng theo doanh thu; bằng doanh thu
            thì đồng hạng. Ban được tính theo nhóm tại từng tuần, thành viên đổi
            ban có thể xuất hiện ở nhiều ban trong giai đoạn. Lãi đóng góp tính
            trên phần hàng thành viên đã bán/hư/tặng; chưa gồm chi phí tại kho
            trung tâm, hoa hồng và chi phí vận hành.
            {publicView
              ? " Trang công khai chỉ đọc; dữ liệu cập nhật theo báo cáo đã duyệt."
              : ""}
          </p>
        </>
      )}
    </>
  );
}

export function PublicFundraising() {
  return (
    <div className="public-shell">
      <header className="public-bar">
        <a
          className="public-brand"
          href="/live"
          aria-label="Bảng xếp hạng công khai"
        >
          <img src="/logoclb.png" alt="" />
          <span>
            <strong>Bảng xếp hạng gây quỹ</strong>
            <small>Xuân Tình Nguyện 2026</small>
          </span>
        </a>
        <div className="public-bar-actions">
          <span className="public-live">
            <i aria-hidden="true" /> Công khai
          </span>
          <a className="btn sm ghost" href="/">
            Đăng nhập
          </a>
        </div>
      </header>
      <main className="public-workspace">
        <Fundraising publicView />
      </main>
      <footer className="public-foot">
        <span>Chỉ hiển thị báo cáo đã duyệt · Trang chỉ đọc</span>
        <a href="/">Cổng thành viên</a>
      </footer>
    </div>
  );
}
