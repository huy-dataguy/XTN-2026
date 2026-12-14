import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../shared/api";
import type { Fundraising, User } from "../shared/types";
import {
  GroupPodiumCard,
  MemberRankRow,
  ParticipationRing,
  kpiLabel,
  rankLabel,
} from "../shared/leaderboard";
import { ErrorNotice, Icon, money, weekRange } from "../shared/ui";

export function FundraisingSpotlight({
  user,
  from,
  to,
}: {
  user: User;
  from: string;
  to: string;
}) {
  const view: "week" | "phase" = from === to ? "week" : "phase";
  const query = useQuery({
    queryKey: ["fundraising", "private", from, to],
    queryFn: () =>
      api<Fundraising>(`/analytics/fundraising?from=${from}&to=${to}`),
  });

  const data = query.data;
  const groups = data?.groups || [];
  const members = data?.members || [];
  const maxRevenue = groups.reduce(
    (value, group) => Math.max(value, group.revenue),
    0,
  );
  const maxMemberRevenue = members.reduce(
    (value, member) => Math.max(value, member.revenue),
    0,
  );
  const topGroups = groups.filter((group) => group.rank != null).slice(0, 3);
  const topMembers = members.filter((member) => member.rank != null).slice(0, 5);
  const self = members.find((member) => member.memberId === user.id);
  const selfInTop = topMembers.some(
    (member) => member.memberId === user.id,
  );
  const myGroupName =
    self?.group ||
    (user.role === "DISTRIBUTOR" ? user.group || "" : "");
  const myGroup = groups.find((group) => group.group === myGroupName);
  const fullLink = `/fundraising?view=${view}&from=${from}&to=${to}`;
  const empty = !topGroups.length && !topMembers.length;

  return (
    <section className="panel leaderboard-panel spotlight">
      <div className="leaderboard-head">
        <div>
          <span className="eyebrow">Thi đua gây quỹ</span>
          <h2>
            {view === "week"
              ? "Bảng xếp hạng tuần"
              : "Bảng xếp hạng giai đoạn"}
          </h2>
          <small>
            {view === "week" ? `Tuần ${from} · ` : "Giai đoạn "}
            {weekRange(from, to)} · xếp theo doanh thu đã duyệt
          </small>
        </div>
        <div className="spotlight-actions">
          {data && (
            <ParticipationRing
              value={data.totals.participatingMembers}
              total={data.totals.eligibleMembers}
              label="có phát sinh"
            />
          )}
          <Link to={fullLink} className="btn sm">
            Bảng đầy đủ <Icon name="arrow" size={15} />
          </Link>
        </div>
      </div>

      {query.isPending && <p className="loading">Đang tải bảng thi đua…</p>}
      {query.error && (
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      )}

      {data && (
        <>
          {user.role === "DISTRIBUTOR" && (self || myGroup) && (
            <div className="week-metrics spotlight-self">
              <span>
                <strong>{rankLabel(myGroup?.rank ?? null)}</strong> hạng ban
                {myGroupName ? ` · ${myGroupName}` : ""}
              </span>
              <span>
                <strong>{rankLabel(self?.rank ?? null)}</strong> hạng cá nhân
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
          )}

          {empty ? (
            <div className="standby compact">
              <div className="standby-copy">
                <span className="standby-icon">
                  <Icon name="trophy" size={20} />
                </span>
                <div>
                  <strong>Chưa có phát sinh trong phạm vi này</strong>
                  <p>
                    Bảng thi đua sẽ cập nhật khi đơn được giao thành công.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <>
              {topGroups.length > 0 && (
                <div className="spotlight-board">
                  <div className="board-heading">
                    <span className="eyebrow">Ban dẫn đầu</span>
                    <small>{groups.length} ban</small>
                  </div>
                  <div
                    className={`podium ${
                      topGroups.length === 1
                        ? "is-single"
                        : topGroups.length === 2
                          ? "is-pair"
                          : ""
                    }`}
                  >
                    {topGroups.map((group, index) => (
                      <GroupPodiumCard
                        key={group.group}
                        group={group}
                        place={index + 1}
                        max={maxRevenue}
                        mine={group.group === myGroupName}
                      />
                    ))}
                  </div>
                </div>
              )}

              {topMembers.length > 0 && (
                <div className="spotlight-board">
                  <div className="board-heading">
                    <span className="eyebrow">Cá nhân dẫn đầu</span>
                    <small>{members.length} thành viên</small>
                  </div>
                  <div className="rank-chart">
                    {topMembers.map((member) => (
                      <MemberRankRow
                        key={member.memberId}
                        member={member}
                        selfId={user.id}
                        view={view}
                        maxRevenue={maxMemberRevenue}
                      />
                    ))}
                  </div>
                  {self && self.rank != null && !selfInTop && (
                    <>
                      <p className="rank-divider">Vị trí của bạn</p>
                      <div className="rank-chart">
                        <MemberRankRow
                          member={self}
                          selfId={user.id}
                          view={view}
                          maxRevenue={maxMemberRevenue}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
