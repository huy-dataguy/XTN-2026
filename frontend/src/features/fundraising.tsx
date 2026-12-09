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
  Segmented,
  StatCard,
  addDays,
  money,
  monday,
  weekRange,
} from "../shared/ui";

const FALLBACK_GROUP = "Chưa phân nhóm";
const MAX_PHASE_WEEKS = 52;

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
  return (
    <section className="panel">
      <div className="section-head">
        <h2>Xếp hạng ban</h2>
        <small>
          {periodLabel} · {groups.length} ban · theo doanh thu
        </small>
      </div>
      <div className="leader-list">
        {groups.map((group) => (
          <div
            className={`leader-row ${group.group === myGroup ? "is-mine" : ""}`}
            key={group.group}
          >
            <span className={`rank leader-rank ${rankTone(group.rank)}`}>
              {rankLabel(group.rank)}
            </span>
            <div className="leader-copy">
              <strong>
                {group.group}
                {group.group === myGroup && <span className="you">Bạn</span>}
              </strong>
              <small>
                {group.memberCount} thành viên · {group.participatingMembers} có
                phát sinh
                {group.missingTargets > 0
                  ? ` · ${group.missingTargets} lượt thiếu KPI`
                  : ""}
              </small>
            </div>
            <span className="leader-bar" aria-hidden="true">
              <i style={{ width: `${barWidth(group.revenue, max)}%` }} />
            </span>
            <div className="leader-money">
              <strong>{money(group.revenue)}</strong>
              <small>Lãi {money(group.contribution)}</small>
            </div>
            <Badge tone={kpiTone(group.achievement, group.complete)}>
              {kpiLabel(group.achievement, group.complete)}
            </Badge>
          </div>
        ))}
        {!groups.length && (
          <p className="muted">Chưa có kết quả trong phạm vi này.</p>
        )}
      </div>
    </section>
  );
}

function MemberRow({
  member,
  selfId,
  view,
  maxRevenue,
}: {
  member: FundraisingMember;
  selfId: string;
  view: "week" | "phase";
  maxRevenue: number;
}) {
  return (
    <div
      className={`member-row leader-member ${member.memberId === selfId ? "is-self" : ""}`}
      key={member.memberId}
    >
      <span className={`rank leader-rank ${rankTone(member.rank)}`}>
        {rankLabel(member.rank)}
      </span>
      <div className="member-copy">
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
      <span className="member-bar" aria-hidden="true">
        <i style={{ width: `${barWidth(member.revenue, maxRevenue)}%` }} />
      </span>
      <div className="member-money">
        <strong>{money(member.revenue)}</strong>
        <small>
          {member.sold} sản phẩm · lãi {money(member.contribution)}
        </small>
      </div>
      <Badge tone={kpiTone(member.achievement, member.complete)}>
        {kpiLabel(member.achievement, member.complete)}
      </Badge>
    </div>
  );
}

export default function Fundraising({ user }: { user: User }) {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "phase" ? "phase" : "week";
  const fromParam = params.get("from");
  const toParam = params.get("to");
  const from = fromParam ? normalizeWeek(fromParam) : monday();
  const to =
    view === "week" ? from : toParam ? normalizeWeek(toParam) : from;
  const current = monday();
  const [search, setSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState("ALL");
  const [expanded, setExpanded] = useState(false);

  const query = useQuery({
    queryKey: ["fundraising", from, to],
    queryFn: () =>
      api<Fundraising>(`/analytics/fundraising?from=${from}&to=${to}`),
  });
  const kpiQuery = useQuery({
    queryKey: ["kpi", from, to],
    queryFn: () => api<KpiOverview>(`/kpi?from=${from}&to=${to}`),
    enabled: view === "phase",
  });

  const data = query.data;
  const totals = data?.totals;
  const groups = useMemo(() => data?.groups || [], [data]);
  const members = useMemo(() => data?.members || [], [data]);
  const self = members.find((member) => member.memberId === user.id);
  const myGroupName = self?.group || user.group || FALLBACK_GROUP;
  const myGroup = groups.find((group) => group.group === myGroupName);
  const groupOptions = useMemo(
    () => groups.map((group) => group.group),
    [groups],
  );
  const maxRevenue = members.reduce(
    (max, member) => Math.max(max, member.revenue),
    0,
  );
  const term = search.trim().toLowerCase();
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
  const visibleMembers =
    expanded || term || groupFilter !== "ALL"
      ? filteredMembers
      : filteredMembers.slice(0, 12);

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
    setExpanded(false);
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

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Thi đua gây quỹ</h1>
          <p>
            {view === "week"
              ? `Tuần ${from} · ${weekRange(from, to)}`
              : `Giai đoạn ${weekRange(from, to)}`}
            {data?.provisional ? " · Số liệu tạm thời" : ""}
          </p>
        </div>
        <div className="page-actions fundraise-tools">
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

          <section className="panel week-status">
            <div>
              <span className="eyebrow">BAN CỦA BẠN</span>
              <h2>
                {myGroupName}
                {myGroup ? ` · hạng ${rankLabel(myGroup.rank)}/${groups.length}` : ""}
              </h2>
              <p className="muted">
                {myGroup
                  ? groupGap == null
                    ? myGroup.rank === 1
                      ? "Ban của bạn đang dẫn đầu bảng xếp hạng."
                      : "Ban của bạn đang có kết quả trong phạm vi này."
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
                  <strong>{rankLabel(self?.rank ?? null)}</strong> hạng cá nhân
                </span>
                <span>
                  <strong>{money(self?.revenue ?? 0)}</strong> doanh thu
                </span>
                <span>
                  <strong>
                    {self
                      ? kpiLabel(self.achievement, self.complete)
                      : "—"}
                  </strong>{" "}
                  KPI
                </span>
              </div>
            </div>
          </section>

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

          <section className="panel">
            <div className="section-head">
              <h2>Bảng xếp hạng cá nhân</h2>
              <small>
                {view === "week" ? `Tuần ${from}` : "Toàn giai đoạn"} ·{" "}
                {members.length} thành viên
              </small>
            </div>
            <div className="toolbar">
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
                <div className="search-box compact">
                  <input
                    placeholder="Tìm tên hoặc ban"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    aria-label="Tìm thành viên"
                  />
                </div>
              </div>
            </div>
            <div className="member-list">
              {visibleMembers.map((member) => (
                <MemberRow
                  key={member.memberId}
                  member={member}
                  selfId={user.id}
                  view={view}
                  maxRevenue={maxRevenue}
                />
              ))}
              {!filteredMembers.length && (
                <p className="muted">Không có thành viên phù hợp.</p>
              )}
            </div>
            {!expanded &&
              !term &&
              groupFilter === "ALL" &&
              members.length > visibleMembers.length && (
                <button
                  type="button"
                  className="btn sm ghost show-all"
                  onClick={() => setExpanded(true)}
                >
                  Xem tất cả {members.length}
                </button>
              )}
            {expanded && !term && groupFilter === "ALL" && (
              <button
                type="button"
                className="btn sm ghost show-all"
                onClick={() => setExpanded(false)}
              >
                Thu gọn
              </button>
            )}
          </section>

          <p className="fine-print">
            Chỉ tính báo cáo đã duyệt. Xếp hạng theo doanh thu; bằng doanh thu
            thì đồng hạng. Ban được tính theo nhóm tại từng tuần, thành viên đổi
            ban có thể xuất hiện ở nhiều ban trong giai đoạn. Lãi đóng góp tính
            trên phần hàng thành viên đã bán/hư/tặng; chưa gồm chi phí tại kho
            trung tâm, hoa hồng và chi phí vận hành.
          </p>
        </>
      )}
    </>
  );
}
