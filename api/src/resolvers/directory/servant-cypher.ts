const servantCypher = {
  disconnectChurchLeader: `
   MATCH (church {id: $churchId})
   WHERE church:Bacenta OR church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight OR church:Denomination
   MATCH (church)<-[oldLeads:LEADS]-(leader:Member)
   DELETE oldLeads
   
   WITH church, leader

   OPTIONAL MATCH (bacenta:Bacenta {id: $churchId})
   REMOVE bacenta.momoNumber, bacenta.momoName, bacenta.mobileNetwork, bacenta.recipientCode

   WITH church, leader

   OPTIONAL MATCH (church)-[oldHistory:CURRENT_HISTORY]->(oldLog:ServiceLog)
   SET oldLog.endedAt = coalesce(oldLog.endedAt, datetime())
   DELETE oldHistory

   WITH DISTINCT church, leader
   OPTIONAL MATCH (leader)-[oldLeaderHistory:CURRENT_HISTORY]->(:ServiceLog)
   DELETE oldLeaderHistory

   RETURN leader.id AS id,  leader.firstName AS firstName, leader.lastName AS lastName
   `,

  disconnectChurchAdmin: `
   MATCH (church {id: $churchId})
   WHERE church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight OR church:Denomination
   MATCH (church)<-[oldAdmin:IS_ADMIN_FOR]-(admin:Member {id: $adminId})
   DELETE oldAdmin

   RETURN admin.id AS id, admin.firstName AS firstName, admin.lastName AS lastName
   `,
  disconnectChurchArrivalsAdmin: `
   MATCH (church {id: $churchId})
   WHERE church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight
   MATCH (church)<-[oldAdmin:DOES_ARRIVALS_FOR]-(admin:Member)
   DELETE oldAdmin
   
   WITH church, admin
   
   RETURN admin.id AS id,  admin.firstName AS firstName, admin.lastName AS lastName
   `,

  disconnectChurchArrivalsCounter: `
   MATCH (church {id: $churchId}) 
   WHERE church:Stream
   MATCH (church)<-[oldAdmin:COUNTS_ARRIVALS_FOR]-(admin:Member {id: $arrivalsCounterId})
   DELETE oldAdmin
   
   WITH church, admin
   
   RETURN admin.id AS id,  admin.firstName AS firstName, admin.lastName AS lastName
   `,

  disconnectChurchArrivalsPayer: `
   MATCH (church {id: $churchId}) 
   WHERE church:Council
   MATCH (church)<-[oldAdmin:IS_ARRIVALS_PAYER_FOR]-(admin:Member {id: $arrivalsPayerId})
   DELETE oldAdmin
   
   WITH church, admin
   
   
   RETURN admin.id AS id,  admin.firstName AS firstName, admin.lastName AS lastName
   `,

  disconnectChurchTeller: `
   MATCH (church {id: $churchId})
   WHERE church:Stream
   MATCH (church)<-[oldTeller:IS_TELLER_FOR]-(admin:Member {id: $tellerId})
   DELETE oldTeller 
   
   WITH church, admin
   RETURN admin.id AS id,  admin.firstName AS firstName, admin.lastName AS lastName
   `,

  // Create Church Leader Connection
  connectChurchLeader: `
   MATCH (church {id: $churchId})
   WHERE church:Bacenta OR church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight OR church:Denomination
   MATCH (leader:Member {id:$leaderId})
      
   MERGE (leader)-[:LEADS]->(church)
   
   WITH church, leader
   OPTIONAL MATCH (church)<-[:HAS]-(higherChurch)

   RETURN church.id AS id, church.name AS name, higherChurch.id AS higherChurchId, higherChurch.name AS higherChurchName
   `,
  connectChurchAdmin: `
   MATCH (church {id:$churchId})
   WHERE church:Bacenta OR church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight OR church:Denomination
   MATCH (admin:Member {id:$adminId})
   MERGE (admin)-[r:IS_ADMIN_FOR]->(church)
   SET r.isPrimary = true

   WITH church, admin
   OPTIONAL MATCH (church)<-[:HAS]-(higherChurch)
   
   RETURN church.id AS id, church.name AS name, higherChurch.id AS higherChurchId, higherChurch.name AS higherChurchName
   `,

  isPrimaryAdminOfChurch: `
   OPTIONAL MATCH (caller:Active:Member {id: $userId})-[r:IS_ADMIN_FOR]->(church {id: $churchId})
   WHERE (church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight)
   AND coalesce(r.isPrimary, true) = true
   RETURN count(r) > 0 AS isPrimaryAdmin
   `,

  getChurchAdminState: `
   MATCH (church {id: $churchId})
   WHERE church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight
   OPTIONAL MATCH (church)<-[r:IS_ADMIN_FOR]-(a:Member)
   RETURN
     [id IN collect(DISTINCT CASE WHEN a IS NOT NULL AND coalesce(r.isPrimary, true) = true THEN a.id END) WHERE id IS NOT NULL] AS primaryAdminIds,
     [id IN collect(DISTINCT CASE WHEN a IS NOT NULL AND r.isPrimary = false THEN a.id END) WHERE id IS NOT NULL] AS assistantAdminIds
   `,

  connectChurchAssistantAdmin: `
   MATCH (church {id: $churchId})
   WHERE church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight
   MATCH (admin:Member {id: $adminId})
   MERGE (admin)-[r:IS_ADMIN_FOR]->(church)
   SET r.isPrimary = false

   WITH church, admin
   OPTIONAL MATCH (church)<-[:HAS]-(higherChurch)

   RETURN church.id AS id, church.name AS name, higherChurch.id AS higherChurchId, higherChurch.name AS higherChurchName
   `,

  disconnectChurchAssistantAdmin: `
   MATCH (church {id: $churchId})
   WHERE church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight
   MATCH (church)<-[oldAdmin:IS_ADMIN_FOR]-(admin:Member {id: $adminId})
   WHERE oldAdmin.isPrimary = false
   DELETE oldAdmin

   RETURN admin.id AS id, admin.firstName AS firstName, admin.lastName AS lastName
   `,

  promoteChurchAssistantAdmin: `
   MATCH (church {id: $churchId})
   WHERE church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight
   MATCH (admin:Member {id: $adminId})-[targetRel:IS_ADMIN_FOR]->(church)
   WHERE targetRel.isPrimary = false

   OPTIONAL MATCH (church)<-[prevRel:IS_ADMIN_FOR]-(prevPrimary:Member)
   WHERE prevPrimary.id <> admin.id AND coalesce(prevRel.isPrimary, true) = true
   SET prevRel.isPrimary = false
   SET targetRel.isPrimary = true

   WITH church, prevPrimary
   OPTIONAL MATCH (church)<-[:HAS]-(higherChurch)

   RETURN church.id AS id, church.name AS name, higherChurch.id AS higherChurchId, higherChurch.name AS higherChurchName,
     prevPrimary.id AS prevPrimaryId, prevPrimary.firstName AS prevPrimaryFirstName, prevPrimary.lastName AS prevPrimaryLastName
   `,

  getChurchAllAdmins: `
   MATCH (church {id: $churchId})
   WHERE church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight
   OPTIONAL MATCH (church)<-[:IS_ADMIN_FOR]-(admin:Member)
   RETURN collect(DISTINCT admin.id) AS adminIds
   `,

  lockChurchAdminState: `
   MATCH (church {id: $churchId})
   WHERE church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight
   SET church.adminLockVersion = coalesce(church.adminLockVersion, 0) + 1
   RETURN church.id AS id
   `,

  connectChurchArrivalsAdmin: `
   MATCH (church {id:$churchId})<-[:HAS]-(higherChurch)
   WHERE church:Governorship OR church:Council OR church:Stream OR church:Campus
   MATCH (admin:Member {id: $arrivalsAdminId})
   MERGE (admin)-[:DOES_ARRIVALS_FOR]->(church)
   
   RETURN church.id AS id, church.name AS name, higherChurch.id AS higherChurchId, higherChurch.name AS higherChurchName
   `,

  connectChurchArrivalsCounter: `
   MATCH (church {id:$churchId})<-[:HAS]-(higherChurch)
   WHERE church:Stream
   MATCH (admin:Member {id: $arrivalsCounterId})
   MERGE (admin)-[:COUNTS_ARRIVALS_FOR]->(church)
   
   RETURN church.id AS id, church.name AS name, higherChurch.id AS higherChurchId, higherChurch.name AS higherChurchName
   `,

  connectChurchArrivalsPayer: `
   MATCH (church {id:$churchId})<-[:HAS]-(higherChurch)
   WHERE church:Council
   MATCH (admin:Member {id: $arrivalsPayerId})
   MERGE (admin)-[:IS_ARRIVALS_PAYER_FOR]->(church)
   
   RETURN church.id AS id, church.name AS name, higherChurch.id AS higherChurchId, higherChurch.name AS higherChurchName
   `,

  connectChurchTeller: `
   MATCH (church {id:$churchId})<-[:HAS]-(higherChurch)
   WHERE church:Stream
   MATCH (admin:Member {id: $tellerId})
   MERGE (admin)-[:IS_TELLER_FOR]->(church)
   
   RETURN church.id AS id, church.name AS name, higherChurch.id AS higherChurchId, higherChurch.name AS higherChurchName
   `,
  // Create the service log and returns its ID

  createHistoryLog: `
   CREATE (log:HistoryLog)
     SET log.id = apoc.create.uuid(),
      log.timeStamp = datetime(),
      log.historyRecord = $historyRecord
   
      RETURN log.id AS id
   `,

  makeHistoryServiceLog: `
   MATCH (swellDate:SwellDate)
      WITH swellDate ORDER BY swellDate.date DESC LIMIT 1
   MATCH (log:HistoryLog {id: $logId})
   SET log.priority= $priority
   SET log:ServiceLog

   WITH log, swellDate
   CREATE (target:Target {id: apoc.create.uuid()})
      SET target.target = 8,
      target.date = swellDate.date
   MERGE (log)-[:HAS_TARGET]->(target)
   RETURN log AS log
   `,

  // Connect log  leader, new church, and old leader
  connectServiceLog: `
   MATCH (church {id: $churchId})
   WHERE church:Bacenta OR church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight OR church:Denomination
   OR church:ClosedBacenta
   MATCH (leader:Member {id: $servantId})
   MATCH (currentUser:Member {id: $jwt.userId})
   MATCH (log:ServiceLog {id: $logId})
   
   MERGE (date:TimeGraph {date: date()})
   MERGE (log)-[:LOGGED_BY]->(currentUser)
   MERGE (log)-[:RECORDED_ON]->(date)
   MERGE (leader)-[:HAS_HISTORY]->(log)
   MERGE (church)-[:HAS_HISTORY]->(log)

   // SYN-220: a church has exactly ONE current service log, and a leader exactly one.
   // CURRENT_HISTORY is what the aggregators follow to decide where a week's numbers belong, so a
   // church holding two of them resolves services through both and double-reports. This MERGE only
   // ever ADDED an edge; nothing retired the previous one, which is why the invariant could drift.
   // disconnectChurchLeader (above) already deletes CURRENT_HISTORY on the way out — this is the
   // same rule applied on the way in. Scoped by id so it never deletes the edge being created.
   WITH church, leader, log
   OPTIONAL MATCH (church)-[staleChurch:CURRENT_HISTORY]->(other:ServiceLog)
      WHERE other.id <> $logId
   DELETE staleChurch
   WITH DISTINCT church, leader, log
   OPTIONAL MATCH (leader)-[staleLeader:CURRENT_HISTORY]->(otherLeaderLog:ServiceLog)
      WHERE otherLeaderLog.id <> $logId
   DELETE staleLeader

   WITH DISTINCT church, leader, log
   MERGE (leader)-[:CURRENT_HISTORY]->(log)
   MERGE (church)-[:CURRENT_HISTORY]->(log)
   
   WITH church, log
      MATCH (oldLeader:Member {id: $oldServantId})
      MERGE (oldLeader)-[:OLD_HISTORY]->(log)
   
   WITH church
   MATCH (swellDate:SwellDate)
   OPTIONAL MATCH (isBacenta:Bacenta {id: $churchId})-[:CURRENT_HISTORY]->(log:ServiceLog)
   WITH church, log, isBacenta, swellDate ORDER BY swellDate.date DESC LIMIT 1
   MATCH (target:Target {code: isBacenta.code + '-' + toString(swellDate.date)})
   MERGE (log)-[:HAS_TARGET]->(target)
     SET target.target = 0,
     target.id = apoc.create.uuid(),
     target.date = swellDate.date

   RETURN church.id AS id
   `,

  // Connect log to leader, new church, and old leader
  // First Connection
  connectHistoryLog: `
   MATCH (church {id:$churchId})
   WHERE church:Bacenta OR church:Governorship OR church:Council OR church:Stream
   OR church:Campus OR church:Oversight OR church:Denomination
   OR church:ClosedBacenta
   MATCH (leader:Member {id: $servantId})
   MATCH (currentUser:Member {id: $jwt.userId})
   MATCH (log:HistoryLog {id: $logId})
   
   MERGE (date:TimeGraph {date: date()})
   CREATE (log)-[:LOGGED_BY]->(currentUser)
   CREATE (log)-[:RECORDED_ON]->(date)
   CREATE (leader)-[:HAS_HISTORY]->(log)
   CREATE (church)-[:HAS_HISTORY]->(log)
   
   RETURN church.id AS id
   `,
}

export default servantCypher
