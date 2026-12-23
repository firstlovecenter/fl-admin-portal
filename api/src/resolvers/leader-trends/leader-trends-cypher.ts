export const LEADER_TRENDS_CYPHER = {
  getLeaderProfile: `
    MATCH (member:Member {id: $memberId})
    WHERE EXISTS {
      MATCH (member)-[:BELONGS_TO]->(b:Bacenta)
      WHERE b.id IN $adminReach
    } OR EXISTS {
      MATCH (member)-[:LEADS|HAS_HISTORY]->(c)
      WHERE any(l IN labels(c) WHERE l IN ['Bacenta','ClosedBacenta','Governorship','ClosedGovernorship','Council','ClosedCouncil','Stream','ClosedStream','Campus','ClosedCampus','Oversight','ClosedOversight','Denomination'])
        AND (
          c.id IN $adminReach
          OR EXISTS {
            MATCH (c)<-[:HAS*1..6]-(ancestor)
            WHERE ancestor.id IN $adminReach
          }
        )
    }
    OPTIONAL MATCH (member)-[:HAS_GENDER]->(gender:Gender)
    OPTIONAL MATCH (member)-[:HAS_TITLE]->(title:Title)
    WITH member, gender, title
    ORDER BY title.priority DESC
    RETURN member.id AS id,
           member.firstName AS firstName,
           member.lastName AS lastName,
           member.pictureUrl AS pictureUrl,
           head(collect(title.name)) AS currentTitle,
           gender.gender AS gender
  `,

  getLeaderTenures: `
    MATCH (member:Member {id: $memberId})-[:HAS_HISTORY]->(log:ServiceLog)<-[:HAS_HISTORY]-(church)
    WHERE any(l IN labels(church) WHERE l IN ['Bacenta','ClosedBacenta','Governorship','ClosedGovernorship','Council','ClosedCouncil','Stream','ClosedStream','Campus','ClosedCampus','Oversight','ClosedOversight','Denomination'])
      AND (
        church.id IN $adminReach
        OR EXISTS {
          MATCH (church)<-[:HAS*1..6]-(ancestor)
          WHERE ancestor.id IN $adminReach
        }
      )
    OPTIONAL MATCH (log)-[:RECORDED_ON]->(recDate:TimeGraph)
    OPTIONAL MATCH (church)<-[:HAS*0..4]-(campus:Campus)
    WITH DISTINCT member, log, church, recDate, campus,
         coalesce(log.timeStamp, datetime({date: recDate.date})) AS startDt
    CALL {
      WITH church
      OPTIONAL MATCH (church)<-[:HAS*1..6]-(spineAncestor:Bacenta|Governorship|Council|Stream|Campus|Oversight|Denomination)
      RETURN collect(DISTINCT spineAncestor.id) AS ancestorChurchIds
    }
    OPTIONAL MATCH (church)-[:HAS_HISTORY]->(nextLog:ServiceLog)
    WHERE nextLog.id <> log.id
      AND coalesce(nextLog.timeStamp, datetime({epochSeconds: 0})) > coalesce(startDt, datetime({epochSeconds: 0}))
    WITH member, log, church, campus, startDt, ancestorChurchIds,
         min(nextLog.timeStamp) AS nextLogStartedAt
    RETURN log.id AS serviceLogId,
           church.id AS churchId,
           church.name AS churchName,
           labels(church) AS churchLabels,
           coalesce(log.priority, 7) AS priority,
           (EXISTS { MATCH (member)-[:LEADS]->(church) }
             AND EXISTS { MATCH (church)-[:CURRENT_HISTORY]->(log) }) AS isCurrent,
           CASE WHEN startDt IS NOT NULL THEN toString(date(startDt)) ELSE NULL END AS startedOn,
           CASE WHEN log.endedAt IS NOT NULL THEN toString(date(log.endedAt)) ELSE NULL END AS endedAt,
           CASE WHEN nextLogStartedAt IS NOT NULL THEN toString(date(nextLogStartedAt)) ELSE NULL END AS nextLogStartedOn,
           campus.currency AS campusCurrency,
           coalesce(campus.noIncomeTracking, church.noIncomeTracking, false) AS noIncomeTracking,
           ancestorChurchIds
  `,

  getBacentaLogServices: `
    UNWIND $logIds AS logId
    MATCH (log:ServiceLog {id: logId})-[:HAS_SERVICE]->(record:ServiceRecord)-[:SERVICE_HELD_ON]->(t:TimeGraph)
    WHERE NOT record:NoService
    RETURN log.id AS serviceLogId,
           record.id AS id,
           toString(t.date) AS date,
           t.date.week AS week,
           t.date.year AS year,
           coalesce(record.attendance, 0) AS attendance,
           coalesce(record.income, 0.0) AS income,
           coalesce(record.dollarIncome, 0.0) AS dollarIncome,
           (record.bankingSlip IS NOT NULL
             OR record.transactionStatus = 'success'
             OR record.tellerConfirmationTime IS NOT NULL) AS isBanked
  `,

  getBacentaLogBussing: `
    UNWIND $logIds AS logId
    MATCH (log:ServiceLog {id: logId})-[:HAS_BUSSING]->(record:BussingRecord)-[:BUSSED_ON]->(t:TimeGraph)
    RETURN log.id AS serviceLogId,
           record.id AS id,
           toString(t.date) AS date,
           t.date.week AS week,
           t.date.year AS year,
           coalesce(record.attendance, 0) AS attendance,
           record.numberOfSprinters AS numberOfSprinters,
           record.numberOfUrvans AS numberOfUrvans,
           record.numberOfCars AS numberOfCars
  `,

  getHigherChurchLogServices: `
    UNWIND $logIds AS logId
    MATCH (log:ServiceLog {id: logId})-[:HAS_SERVICE_AGGREGATE]->(agg:AggregateServiceRecord)
    RETURN log.id AS serviceLogId,
           agg.id AS id,
           agg.week AS week,
           agg.year AS year,
           coalesce(agg.attendance, 0) AS attendance,
           CASE WHEN abs(toFloat(agg.income)) < 1.0e308 THEN toFloat(agg.income) ELSE 0.0 END AS income,
           CASE WHEN abs(toFloat(agg.dollarIncome)) < 1.0e308 THEN toFloat(agg.dollarIncome) ELSE 0.0 END AS dollarIncome,
           agg.currency AS currency,
           agg.numberOfServices AS numberOfServices,
           agg.recomputedAt AS recomputedAt
  `,

  getHigherChurchLogBussing: `
    UNWIND $logIds AS logId
    MATCH (log:ServiceLog {id: logId})-[:HAS_BUSSING_AGGREGATE]->(agg:AggregateBussingRecord)
    RETURN log.id AS serviceLogId,
           agg.id AS id,
           agg.week AS week,
           agg.year AS year,
           coalesce(agg.attendance, 0) AS attendance,
           agg.numberOfSprinters AS numberOfSprinters,
           agg.numberOfUrvans AS numberOfUrvans,
           agg.numberOfCars AS numberOfCars,
           agg.recomputedAt AS recomputedAt
  `,

  searchCurrentLeadersForTrends: `
    MATCH (member:Active:Member)-[:LEADS]->(church)
    WHERE any(l IN labels(church) WHERE l IN ['Bacenta','Governorship','Council','Stream','Campus','Oversight','Denomination'])
      AND church.id IN $adminReach
      AND ($level = 'ALL' OR $level IN labels(church))
      AND (
        $searchKey = ''
        OR toLower(coalesce(member.firstName, '') + ' ' + coalesce(member.lastName, '')) CONTAINS $searchKey
        OR toLower(coalesce(church.name, '')) CONTAINS $searchKey
      )
    WITH member,
         collect(DISTINCT {
           id: church.id,
           name: church.name,
           labels: labels(church),
           isCurrent: true
         }) AS activeChurches
    OPTIONAL MATCH (member)-[:HAS_HISTORY]->(histLog:ServiceLog)
    WITH member, activeChurches, count(DISTINCT histLog) AS tenureCount
    OPTIONAL MATCH (member)-[:HAS_GENDER]->(gender:Gender)
    OPTIONAL MATCH (member)-[:HAS_TITLE]->(title:Title)
    WITH member, activeChurches, tenureCount, gender, title
    ORDER BY title.priority DESC
    WITH member, activeChurches, tenureCount, gender, head(collect(title.name)) AS currentTitle
    RETURN member.id AS id,
           member.firstName AS firstName,
           member.lastName AS lastName,
           member.pictureUrl AS pictureUrl,
           currentTitle,
           gender.gender AS gender,
           activeChurches,
           tenureCount
    ORDER BY member.firstName ASC, member.lastName ASC
    SKIP $offset LIMIT $limit
  `,

  searchAllLeadersForTrends: `
    MATCH (member:Member)-[:HAS_HISTORY]->(log:ServiceLog)<-[:HAS_HISTORY]-(church)
    WHERE any(l IN labels(church) WHERE l IN ['Bacenta','ClosedBacenta','Governorship','ClosedGovernorship','Council','ClosedCouncil','Stream','ClosedStream','Campus','ClosedCampus','Oversight','ClosedOversight','Denomination'])
      AND (
        church.id IN $adminReach
        OR EXISTS {
          MATCH (church)<-[:HAS*1..6]-(ancestor)
          WHERE ancestor.id IN $adminReach
        }
      )
      AND (
        $level = 'ALL'
        OR $level IN labels(church)
        OR ('Closed' + $level) IN labels(church)
      )
      AND (
        $searchKey = ''
        OR toLower(coalesce(member.firstName, '') + ' ' + coalesce(member.lastName, '')) CONTAINS $searchKey
        OR toLower(coalesce(church.name, '')) CONTAINS $searchKey
      )
    WITH DISTINCT member
    OPTIONAL MATCH (member)-[:LEADS]->(activeChurch)
    WHERE any(l IN labels(activeChurch) WHERE l IN ['Bacenta','Governorship','Council','Stream','Campus','Oversight','Denomination'])
      AND activeChurch.id IN $adminReach
    WITH member,
         collect(DISTINCT CASE
           WHEN activeChurch IS NOT NULL THEN {
             id: activeChurch.id,
             name: activeChurch.name,
             labels: labels(activeChurch),
             isCurrent: true
           }
         END) AS rawActiveChurches
    OPTIONAL MATCH (member)-[:HAS_HISTORY]->(histLog:ServiceLog)
    WITH member,
         [c IN rawActiveChurches WHERE c IS NOT NULL] AS activeChurches,
         count(DISTINCT histLog) AS tenureCount
    OPTIONAL MATCH (member)-[:HAS_GENDER]->(gender:Gender)
    OPTIONAL MATCH (member)-[:HAS_TITLE]->(title:Title)
    WITH member, activeChurches, tenureCount, gender, title
    ORDER BY title.priority DESC
    WITH member, activeChurches, tenureCount, gender, head(collect(title.name)) AS currentTitle
    RETURN member.id AS id,
           member.firstName AS firstName,
           member.lastName AS lastName,
           member.pictureUrl AS pictureUrl,
           currentTitle,
           gender.gender AS gender,
           activeChurches,
           tenureCount
    ORDER BY size(activeChurches) DESC, member.firstName ASC, member.lastName ASC
    SKIP $offset LIMIT $limit
  `,

  getChurchLeadershipHandovers: `
    MATCH (church {id: $churchId})-[:HAS_HISTORY]->(log:ServiceLog)<-[:HAS_HISTORY]-(leader:Member)
    WHERE any(l IN labels(church) WHERE l IN ['Bacenta','Governorship','Council','Stream','Campus','Oversight','Denomination'])
    OPTIONAL MATCH (log)-[:RECORDED_ON]->(recDate:TimeGraph)
    OPTIONAL MATCH (leader)-[:HAS_GENDER]->(gender:Gender)
    OPTIONAL MATCH (leader)-[:HAS_TITLE]->(title:Title)
    WITH log, leader, gender, title,
         coalesce(log.timeStamp, datetime({date: recDate.date})) AS startDt
    ORDER BY title.priority DESC
    WITH log, leader, gender, head(collect(title.name)) AS topTitle, startDt
    WHERE startDt IS NOT NULL
    RETURN log.id AS serviceLogId,
           leader.id AS leaderId,
           leader.firstName AS firstName,
           leader.lastName AS lastName,
           topTitle AS leaderTitle,
           gender.gender AS gender,
           leader.pictureUrl AS leaderPictureUrl,
           toString(date(startDt)) AS startedOn,
           date(startDt).week AS week,
           date(startDt).year AS year
    ORDER BY startDt ASC
  `,
}
