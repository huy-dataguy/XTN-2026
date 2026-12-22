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
  OrderWeek,
  User,
} from "../shared/types";
import {
  Badge,
  ErrorNotice,
  Icon,
  StatCard,
  addDays,
  money,
  monday,
  shortDate,
} from "../shared/ui";
import {
  GroupPodiumCard,
  GroupRankRow,
  MemberPodiumCard,
  MemberRankRow,
  ParticipationRing,
  RosterCard,
  kpiLabel,
  rankLabel,
} from "../shared/leaderboard";

const FALLBACK_GROUP = "Chưa phân nhóm";
const MAX_PHASE_WEEKS = 52;
const FIRST_WEEK = "2026-12-07";
const DEFAULT_WEEKS = 7;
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

function dateRangeLabel(from: string, to: string) {
  return `${shortDate(`${from}T00:00:00+07:00`)} – ${shortDate(
    `${to}T00:00:00+07:00`,
  )}`;
}

function GroupBoard({
  groups,
  myGroup,
  periodLabel,
  showProfit,
}: {
  groups: FundraisingGroup[];
  myGroup: string;
  periodLabel: string;
  showProfit: boolean;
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
                showProfit={showProfit}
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
                  showProfit={showProfit}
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
              <p>Bảng xếp hạng sẽ cập nhật ngay khi đơn được giao thành công.</p>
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

function MemberBoard({
  members,
  selfId,
  view,
  periodLabel,
  showProfit,
}: {
  members: FundraisingMember[];
  selfId: string;
  view: "week" | "phase";
  periodLabel: string;
  showProfit: boolean;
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
              showProfit={showProfit}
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
                  Danh sách bên dưới sẽ được xếp hạng khi có đơn được giao thành công.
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
              showProfit={showProfit}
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
  const current = monday();
  const weeksQuery = useQuery({
    queryKey: ["fundraising-order-weeks", publicView ? "public" : "private"],
    queryFn: () =>
      api<{
        items: Array<
          Pick<OrderWeek, "id" | "weekNumber" | "startDate" | "endDate">
        >;
      }>(publicView ? "/public/order-weeks" : "/order-weeks"),
    staleTime: 60000,
  });
  const configuredWeeks = weeksQuery.data?.items || [];
  const configuredDefaultWeeks =
    configuredWeeks.length > DEFAULT_WEEKS
      ? configuredWeeks.slice(-DEFAULT_WEEKS)
      : configuredWeeks;
  const defaultFrom = configuredDefaultWeeks.length
    ? configuredDefaultWeeks[0].startDate
    : addDays(FIRST_WEEK, -(DEFAULT_WEEKS - 1) * 7);
  const defaultTo = configuredDefaultWeeks.length
    ? configuredDefaultWeeks[configuredDefaultWeeks.length - 1].endDate
    : addDays(FIRST_WEEK, 6);
  const legacyView = params.get("view");
  const fromParam = params.get("from");
  const toParam = params.get("to");
  const legacyWeek = legacyView === "week" && fromParam;
  const legacyPhase = legacyView === "phase" && fromParam && toParam;
  const requestedFrom = legacyWeek
    ? normalizeWeek(fromParam)
    : legacyPhase
      ? normalizeWeek(fromParam)
      : fromParam && isDateValue(fromParam)
        ? fromParam
        : defaultFrom;
  const parsedTo = legacyWeek
    ? addDays(requestedFrom, 6)
    : legacyPhase
      ? addDays(normalizeWeek(toParam), 6)
      : toParam && isDateValue(toParam)
        ? toParam
        : defaultTo;
  const requestedTo = parsedTo < requestedFrom ? requestedFrom : parsedTo;
  const configuredStart = configuredWeeks[0]?.startDate;
  const configuredEnd = configuredWeeks[configuredWeeks.length - 1]?.endDate;
  let from = requestedFrom;
  let to = requestedTo;
  if (configuredStart && configuredEnd) {
    if (requestedTo < configuredStart || requestedFrom > configuredEnd) {
      from = defaultFrom;
      to = defaultTo;
    } else {
      if (from < configuredStart) from = configuredStart;
      if (to > configuredEnd) to = configuredEnd;
    }
  }
  const weekFrom = normalizeWeek(from);
  const weekTo = normalizeWeek(to);
  const [copied, setCopied] = useState(false);

  const query = useQuery({
    queryKey: ["fundraising", publicView ? "public" : "private", from, to],
    queryFn: () =>
      api<Fundraising>(
        publicView
          ? `/public/fundraising?from=${weekFrom}&to=${weekTo}&fromDate=${from}&toDate=${to}`
          : `/analytics/fundraising?from=${weekFrom}&to=${weekTo}&fromDate=${from}&toDate=${to}`,
      ),
    enabled: !weeksQuery.isPending,
  });
  const kpiQuery = useQuery({
    queryKey: ["kpi", current],
    queryFn: () => api<KpiOverview>(`/kpi?from=${current}`),
    enabled: !publicView,
  });

  const data = query.data;
  const totals = data?.totals;
  const groups = useMemo(() => data?.groups || [], [data]);
  const members = useMemo(() => data?.members || [], [data]);
  const showProfit = !publicView && user.role === "ADMIN";
  const self = members.find((member) => member.memberId === user.id);
  const myGroupName =
    self?.group ||
    (user.role === "DISTRIBUTOR" ? user.group : "") ||
    FALLBACK_GROUP;
  const myGroup = groups.find((group) => group.group === myGroupName);

  const phaseWindow = () => {
    if (configuredWeeks.length) {
      const firstWeek = configuredWeeks[0];
      const lastWeek = configuredWeeks[configuredWeeks.length - 1];
      return {
        first: firstWeek.startDate,
        last: lastWeek.startDate,
        endDate: lastWeek.endDate,
      };
    }
    const coverageFirst = data?.coverage.firstPeriodId
      ? normalizeWeek(data.coverage.firstPeriodId)
      : weekFrom;
    const coverageLast = data?.coverage.lastPeriodId
      ? normalizeWeek(data.coverage.lastPeriodId)
      : weekTo;
    if (coverageFirst > coverageLast)
      return {
        first: coverageFirst,
        last: coverageFirst,
        endDate: addDays(coverageFirst, 6),
      };
    const earliest = addDays(coverageLast, -(MAX_PHASE_WEEKS * 7 - 7));
    const first = coverageFirst < earliest ? earliest : coverageFirst;
    return { first, last: coverageLast, endDate: addDays(coverageLast, 6) };
  };
  const allData = phaseWindow();
  const allFrom = allData.first;
  const allTo = allData.endDate;
  const earliestCap = addDays(
    normalizeWeek(data?.coverage.lastPeriodId || weekTo),
    -(MAX_PHASE_WEEKS * 7 - 7),
  );
  const clamped =
    !configuredWeeks.length &&
    !!data?.coverage.firstPeriodId &&
    normalizeWeek(data.coverage.firstPeriodId) < earliestCap;
  const isAllData = from === allFrom && to === allTo;
  const isDefaultRange = from === defaultFrom && to === defaultTo;
  const isCurrentWeek = from === current && to === addDays(current, 6);
  const isSingleWeek =
    weekFrom === from && to === addDays(from, 6);
  const configuredWeekFor = (startDate: string) =>
    data?.orderWeeks?.find((week) => week.startDate === startDate) ||
    configuredWeeks.find((week) => week.startDate === startDate) ||
    data?.weeks.find(
      (week) => week.periodId === startDate && week.weekNumber != null,
    ) ||
    null;
  const rangeStartWeek = configuredWeeks.find(
    (week) => week.startDate === from,
  );
  const rangeEndWeek = configuredWeeks.find((week) => week.endDate === to);
  const configuredRangeLabel =
    rangeStartWeek &&
    rangeEndWeek &&
    rangeStartWeek.weekNumber <= rangeEndWeek.weekNumber
      ? rangeStartWeek.weekNumber === rangeEndWeek.weekNumber
        ? `Tuần ${rangeStartWeek.weekNumber}`
        : `Tuần ${rangeStartWeek.weekNumber} – Tuần ${rangeEndWeek.weekNumber}`
      : null;
  const singleWeek = isSingleWeek ? configuredWeekFor(from) : null;
  const periodLabel = isDefaultRange
    ? `7 tuần${configuredRangeLabel ? ` · ${configuredRangeLabel}` : ""} · ${dateRangeLabel(from, to)}`
    : isSingleWeek
      ? singleWeek?.weekNumber != null
        ? `Tuần ${singleWeek.weekNumber} · ${dateRangeLabel(from, to)}`
        : `Tuần ${from} · ${dateRangeLabel(from, to)}`
      : configuredRangeLabel
        ? `Giai đoạn ${configuredRangeLabel} · ${dateRangeLabel(from, to)}`
        : `Giai đoạn ${dateRangeLabel(from, to)}`;
  const phaseOptions = (kpiQuery.data?.phases || [])
    .filter((phase) => phase.startPeriod <= current)
    .sort((a, b) => a.startPeriod.localeCompare(b.startPeriod));
  const selectedPhase = isAllData
    ? undefined
    : phaseOptions.find((phase) => {
        const end = phase.endPeriod > current ? current : phase.endPeriod;
        return phase.startPeriod === weekFrom && end === weekTo;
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

  const setRange = (nextFrom: string, nextTo: string) => {
    if (!isDateValue(nextFrom) || !isDateValue(nextTo)) return;
    const safeTo = nextTo < nextFrom ? nextFrom : nextTo;
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("view");
      next.set("from", nextFrom);
      next.set("to", safeTo);
      return next;
    });
  };
  const chooseDefault = () => setRange(defaultFrom, defaultTo);
  const chooseCurrentWeek = () =>
    setRange(current, addDays(current, 6));
  const chooseAll = () => setRange(allFrom, allTo);
  const choosePhase = (phase: KpiPhase) => {
    const end = phase.endPeriod > current ? current : phase.endPeriod;
    if (phase.startPeriod > end) return;
    setRange(phase.startPeriod, addDays(end, 6));
  };
  const changeFrom = (value: string) => {
    if (!isDateValue(value)) return;
    setRange(value, value > to ? value : to);
  };
  const changeTo = (value: string) => {
    if (!isDateValue(value)) return;
    setRange(value < from ? value : from, value);
  };
  const copyPublicLink = async () => {
    const url = `${window.location.origin}/live?from=${from}&to=${to}`;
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
          <h1>
            {publicView ? "Bảng xếp hạng thi đua" : "Thành tích thi đua"}
          </h1>
          <p>
            {periodLabel}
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
          <div className="week-picker">
            <input
              type="date"
              aria-label="Từ ngày"
              value={from}
              onChange={(event) => changeFrom(event.target.value)}
            />
            <span className="range-dash">–</span>
            <input
              type="date"
              aria-label="Đến ngày"
              min={from}
              value={to}
              onChange={(event) => changeTo(event.target.value)}
            />
          </div>
        </div>
      </header>

      <div className="chip-row">
        <button
          type="button"
          className={`chip ${isDefaultRange ? "active" : ""}`}
          onClick={chooseDefault}
        >
          7 tuần
        </button>
        <button
          type="button"
          className={`chip ${isCurrentWeek ? "active" : ""}`}
          onClick={chooseCurrentWeek}
        >
          Tuần này
        </button>
        <button
          type="button"
          className={`chip ${isAllData ? "active" : ""}`}
          onClick={chooseAll}
        >
          Toàn bộ dữ liệu
        </button>
        {(configuredWeeks.length ? configuredWeeks : data?.orderWeeks || []).map((week) => (
          <button
            type="button"
            key={week.id}
            className={`chip ${
              from === week.startDate && to === week.endDate ? "active" : ""
            }`}
            onClick={() => setRange(week.startDate, week.endDate)}
            title={dateRangeLabel(week.startDate, week.endDate)}
          >
            Tuần {week.weekNumber}
          </button>
        ))}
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
              {dateRangeLabel(phase.startPeriod, addDays(end, 6))}
            </button>
          );
        })}
      </div>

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
              đổi sau khi đơn được giao thành công.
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
            {showProfit && (
              <StatCard
                label="Lãi đóng góp"
                value={money(totals.contribution)}
                hint="Doanh thu trừ giá vốn hàng bán, hàng hư và hàng tặng. Chưa trừ hoa hồng và chi phí vận hành."
                icon="wallet-in"
              />
            )}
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

          {data.weeks.length > 1 && (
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
                      {showProfit && <th>Lãi đóng góp</th>}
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
                            <strong>
                              {week.weekNumber != null
                                ? `Tuần ${week.weekNumber}`
                                : week.periodId}
                            </strong>
                            <small>
                              {week.weekStartDate && week.weekEndDate
                                ? dateRangeLabel(
                                    week.weekStartDate,
                                    week.weekEndDate,
                                  )
                                : dateRangeLabel(
                                    week.periodId,
                                    addDays(week.periodId, 6),
                                  )}
                              {" · "}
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
                          {showProfit && (
                            <td>{money(week.totals.contribution)}</td>
                          )}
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
                                setRange(
                                  week.periodId,
                                  addDays(week.periodId, 6),
                                )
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
            periodLabel={periodLabel}
            showProfit={showProfit}
          />

          <MemberBoard
            members={members}
            selfId={user.id}
            view={data.weeks.length > 1 ? "phase" : "week"}
            periodLabel={periodLabel}
            showProfit={showProfit}
          />

          <p className="fine-print">
            KPI tính theo giá trị đơn đã duyệt; xếp hạng theo doanh thu đơn đã
            giao thành công, bằng doanh thu thì đồng hạng. Ban được tính theo
            nhóm tại từng tuần, thành viên đổi ban có thể xuất hiện ở nhiều ban
            trong giai đoạn.
            {showProfit
              ? " Lãi đóng góp tính trên đơn đã giao; chưa gồm chi phí tại kho trung tâm, hoa hồng và chi phí vận hành."
              : ""}
            {publicView
              ? " Trang công khai chỉ đọc; dữ liệu cập nhật theo đơn đã giao thành công."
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
        <span>Chỉ hiển thị đơn đã giao thành công · Trang chỉ đọc</span>
        <a href="/">Cổng thành viên</a>
      </footer>
    </div>
  );
}
