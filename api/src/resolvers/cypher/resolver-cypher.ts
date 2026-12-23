export const matchMemberFromAuthId = `
 MATCH (member:Member  {id: $jwt.userId})
 RETURN member
`
export const updateMemberBacenta = `
  MATCH (member:Active:Member {id: $id}) 
  MATCH (bacenta:Bacenta {id: $bacentaId})

  OPTIONAL MATCH (member)-[previous:BELONGS_TO]-> (:Bacenta)
  DELETE previous

  MERGE (member)-[:BELONGS_TO]-> (bacenta)
  RETURN member
  `

// SYN-290: runs only after assertScopeViaMember, so the scope filter the old
// SDL @cypher carried is not repeated here.
export const setMemberStickyNote = `
  MATCH (member:Active:Member {id: $id})
  SET member.stickyNote = $stickyNote
  RETURN member
`

export const matchMemberQuery = `

MATCH (member:Member {id: $id})
RETURN member {
  .id,
  .firstName,
  .lastName,
  .email,
  
  leadsBacenta: [bacenta IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:LEADS]->(bacenta:Bacenta) RETURN bacenta", {this: member}) | bacenta {.id, .name}],
  leadsGovernorship: [governorship IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:LEADS]->(governorship:Governorship) RETURN governorship", {this: member}) | governorship {.id, .name}],
  leadsCouncil: [council IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:LEADS]->(council:Council) RETURN council", {this: member}) | council {.id, .name}],
  leadsStream: [stream IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:LEADS]->(stream:Stream) RETURN stream", {this: member}) | stream {.id, .name}],
  leadsCampus: [campus IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:LEADS]->(campus:Campus) RETURN campus", {this: member}) | campus {.id, .name}],
  
  isAdminForCampus: [adminCampus IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:IS_ADMIN_FOR]->(adminCampus:Campus) RETURN adminCampus", {this: member}) | adminCampus {.id, .name}],
  isAdminForGovernorship: [adminGovernorship IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:IS_ADMIN_FOR]->(adminGovernorship:Governorship) RETURN adminGovernorship", {this: member}) | adminGovernorship {.id, .name}],
  isAdminForCouncil: [adminCouncil IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:IS_ADMIN_FOR]->(adminCouncil:Council) RETURN adminCouncil", {this: member}) | adminCouncil {.id, .name}],
  isAdminForStream: [adminStream IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:IS_ADMIN_FOR]->(adminStream:Stream) RETURN adminStream", {this: member}) | adminStream {.id, .name}],
  
  isArrivalsAdminForGovernorship: [arrivalsAdminGovernorship IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:DOES_ARRIVALS_FOR]->(arrivalsAdminGovernorship:Governorship) RETURN arrivalsAdminGovernorship", {this: member}) | arrivalsAdminGovernorship {.id, .name}],
  isArrivalsAdminForCouncil: [arrivalsAdminCouncil IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:DOES_ARRIVALS_FOR]->(arrivalsAdminCouncil:Council) RETURN arrivalsAdminCouncil", {this: member}) | arrivalsAdminCouncil {.id, .name}],
  isArrivalsAdminForStream: [arrivalsAdminStream IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:DOES_ARRIVALS_FOR]->(arrivalsAdminStream:Stream) RETURN arrivalsAdminStream", {this: member}) | arrivalsAdminStream {.id, .name}],
  isArrivalsAdminForCampus: [arrivalsAdminCampus IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:DOES_ARRIVALS_FOR]->(arrivalsAdminCampus:Campus) RETURN arrivalsAdminCampus", {this: member}) | arrivalsAdminCampus {.id, .name}],
  
  isArrivalsCounterForStream: [arrivalsCounterStream IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:COUNTS_ARRIVALS_FOR]->(arrivalsCounterStream:Stream) RETURN arrivalsCounterStream", {this: member}) | arrivalsCounterStream {.id, .name}],
  isArrivalsPayerForCouncil: [arrivalsPayerCouncil IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:CONFIRMS_ARRIVALS_FOR]->(arrivalsPayerCouncil:Council) RETURN arrivalsPayerCouncil", {this: member}) | arrivalsPayerCouncil {.id, .name}]
} AS member
  `

export const updateMemberAuthId = `
MATCH (member:Member {id:$id})
RETURN member
`

export const matchMemberOversightQuery = `
MATCH (member:Member {id:$id})
RETURN member { 
  .id,
  .firstName,
  .lastName,
  .email,
  
  leadsOversight: [oversight IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:LEADS]->(oversight:Oversight) RETURN oversight", {this: member}) | oversight {.id, .name}],
  isAdminForOversight: [oversight IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:IS_ADMIN_FOR]->(oversight:Oversight) RETURN oversight", {this: member}) | oversight {.id, .name}]
} AS member
`

export const matchMemberDenominationQuery = `
MATCH (member:Member {id:$id})
RETURN member { 
  .id,
  .firstName,
  .lastName,
  .email,
  
  leadsDenomination: [denomination IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:LEADS]->(denomination:Denomination) RETURN denomination", {this: member}) | denomination {.id, .name}],
  isAdminForDenomination: [denomination IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:IS_ADMIN_FOR]->(denomination:Denomination) RETURN denomination", {this: member}) | denomination {.id, .name}]
} AS member
`

export const matchMemberTellerQuery = `
MATCH (member:Member {id:$id})
RETURN member { 
  .id,
  .firstName,
  .lastName,
  .email,
  
  isTellerForStream: [tellerStream IN apoc.cypher.runFirstColumnMany("MATCH (this)-[:IS_TELLER_FOR]->(tellerStream:Stream) RETURN tellerStream", {this: member}) | tellerStream {.id, .name}]
} AS member 
`

export const matchChurchQuery = `
  MATCH (church {id:$id})
  WHERE church:Bacenta OR church:Governorship OR church:Council OR church:Stream OR church:Campus OR church:Oversight OR church:Denomination
  OR church:ClosedBacenta
  OR church:Ministry

  WITH church, labels(church) as labels
  UNWIND labels AS label
  WITH church, label WHERE label IN ['Bacenta', 'Governorship', 'Council',
  'Stream', 'Campus', 'Oversight', 'Denomination', 'ClosedBacenta', 'Ministry']

  RETURN church.id AS id, church.name AS name, church.firstName AS firstName, church.lastName AS lastName, label AS type
  `

export const getChurchDataQuery = `
  MATCH (church {id:$id})
  WHERE church:Bacenta OR church:Governorship OR church:Council OR church:Stream
  OR church:Campus OR church:Oversight OR church:Denomination
  OR church:Ministry

  MATCH (church)-[:HAS_HISTORY]->(:ServiceLog)-[:HAS_SERVICE]->(records:ServiceRecord)-[:SERVICE_HELD_ON]->(date:TimeGraph)
  WHERE date.date >= date() - duration('P8W')
  
  OPTIONAL MATCH (church)-[:HAS_HISTORY]->(:ServiceLog)-[:HAS_BUSSING]->(bussing:BussingRecord)-[:BUSSED_ON]->(date:TimeGraph)
  WHERE date.date >= date() - duration('P8W')
  
  WITH records, bussing
  RETURN COLLECT(records.income) as income, COLLECT(records.attendance) as attendance,
  ROUND(AVG(records.income)) AS averageIncome, ROUND(AVG(records.attendance)) AS averageAttendance,
  COLLECT(bussing.attendance) as bussingAttendance, ROUND(AVG(bussing.attendance)) as averageBussingAttendance
`

export const createHistoryLog = `
CREATE (log:HistoryLog)
  SET
   log.id = apoc.create.uuid(),
   log.timeStamp = datetime(),
   log.historyRecord = $log

   WITH member
   MERGE (date:TimeGraph {date: date()})

   WITH member, date
  MATCH (currentUser:Member {id:$jwt.userId})
  CREATE (member)-[:HAS_HISTORY]->(log)
  CREATE (log)-[:LOGGED_BY]->(currentUser)
  CREATE (log)-[:RECORDED_ON]->(date)

RETURN member.id
`

export const checkMemberEmailExists = `
OPTIONAL MATCH (member:Member)
WHERE member.email = $email
OR member.whatsappNumber = $whatsappNumber
RETURN member IS NOT NULL AS predicate, member AS member
`

// Same intent as checkMemberEmailExists but for the UPDATE path: a member must
// not collide with its OWN email/whatsapp, so each match is excluded by id.
// Split into two single-property legs (UNION) so each one can use the unique
// index seek on Member.email / Member.whatsappNumber instead of scanning every
// Member; this runs on every edit. Each leg is null-guarded so an unset value
// never matches another member's null, and returns 0 rows when it has no hit —
// so a collision on email AND a different collision on whatsapp surface as two
// distinct rows (the caller must check both).
export const checkMemberContactExistsOnOther = `
MATCH (member:Member)
WHERE $email IS NOT NULL AND member.email = $email AND member.id <> $id
RETURN member,
       member:Active AS isActive,
       head([(member)-[:BELONGS_TO]->(b:Bacenta) | b.name]) AS bacentaName
UNION
MATCH (member:Member)
WHERE $whatsappNumber IS NOT NULL AND member.whatsappNumber = $whatsappNumber AND member.id <> $id
RETURN member,
       member:Active AS isActive,
       head([(member)-[:BELONGS_TO]->(b:Bacenta) | b.name]) AS bacentaName
`

export const updateMemberDetails = `
MATCH (member:Active:Member {id:$id})
SET
  member.firstName = $firstName,
  member.middleName = $middleName,
  member.lastName = $lastName,
  member.email = CASE $email WHEN '' THEN null ELSE $email END,
  member.phoneNumber = $phoneNumber,
  member.whatsappNumber = $whatsappNumber,
  member.pictureUrl = $pictureUrl

CREATE (log:HistoryLog)
  SET
  log.id = apoc.create.uuid(),
  log.timeStamp = datetime(),
  log.historyRecord = $firstName +' ' +$lastName+' Details were updated'

WITH member, log
MATCH (currentUser:Active:Member {id:$userId})
MATCH (gender:Gender {gender: $gender})
OPTIONAL MATCH (member)-[gen_rel:HAS_GENDER]-> ()
DELETE gen_rel
MERGE (member)-[:HAS_GENDER]-> (gender)
MERGE (member)-[:HAS_HISTORY]->(log)
MERGE (today:TimeGraph {date: date()})
MERGE (log)-[:RECORDED_ON]->(today)
MERGE (log)-[:LOGGED_BY]->(currentUser)

WITH member
CALL {
  WITH member
  WITH member WHERE $dob IS NOT NULL
  MERGE (date:TimeGraph {date: date($dob)})
  WITH member,date
  OPTIONAL MATCH (member)-[r1:WAS_BORN_ON]->()
  DELETE r1
  MERGE (member)-[:WAS_BORN_ON]->(date)
  RETURN count(member) AS memberCount
}

WITH member
CALL {
  WITH member
  WITH member WHERE $maritalStatus IS NOT NULL
  MATCH (maritalStatus:MaritalStatus {status:$maritalStatus})
  OPTIONAL MATCH (member)-[r1:HAS_MARITAL_STATUS]->()
  DELETE r1
  MERGE (member)-[:HAS_MARITAL_STATUS]-> (maritalStatus)
  RETURN count(member) AS memberCount
}

WITH member
CALL {
  WITH member
  WITH member WHERE $occupation IS NOT NULL
  OPTIONAL MATCH (member)-[r1:HAS_OCCUPATION]-> ()
  MERGE (occupation:Occupation {occupation:$occupation})
  DELETE r1
  MERGE (member)-[:HAS_OCCUPATION]-> (occupation)
  RETURN count(member) AS memberCount
}

RETURN member {
  .id,
  .firstName,
  .middleName,
  .lastName,
  .email,
  .phoneNumber,
  .whatsappNumber,
  .pictureUrl,
  gender: head([(member)-[:HAS_GENDER]->(g:Gender) | g { .gender }]),
  maritalStatus: head([(member)-[:HAS_MARITAL_STATUS]->(ms:MaritalStatus) | ms { .status }]),
  dob: head([(member)-[:WAS_BORN_ON]->(t:TimeGraph) | t { .date }]),
  occupation: head([(member)-[:HAS_OCCUPATION]->(o:Occupation) | o { .occupation }])
}
`

// SYN-227 — only servant edges to the seven live church levels block a
// deactivation. The Fellowship and Creative Arts tiers (Ministry, Hub,
// HubCouncil, CreativeArts) were removed with their servant mutations
// (a849f2fa1, 8c62fff15), but edges to their nodes remain in the data. Matching
// any label let those block forever — nothing can remove them, yet the delete
// dialog would tell the admin to. Closing a church swaps its level label for
// its Closed one; the prefix guard keeps any Closed label from counting.
// Not counted here (follow-up): DEPUTY_LEADS and IS_ARRIVALS_PAYER_FOR.
//
// `activeRoles` names each blocking role for the dialog to list. DISTINCT
// makes a duplicated edge one role. No church id is returned: the list can
// name churches outside the caller's scope, and the dialog needs only names.
export const checkMemberHasNoActiveRelationships = `
MATCH (member:Member {id:$id})-[servant:LEADS|DOES_ARRIVALS_FOR|IS_ADMIN_FOR|COUNTS_ARRIVALS_FOR|IS_TELLER_FOR]->(church:Bacenta|Governorship|Council|Stream|Campus|Oversight|Denomination)
WHERE none(label IN labels(church) WHERE label STARTS WITH 'Closed')
WITH DISTINCT church, type(servant) AS edgeType
ORDER BY church.name, church.id, edgeType
RETURN COUNT(*) AS relationshipCount,
COLLECT({
  servantType: CASE edgeType
    WHEN 'LEADS' THEN 'Leader'
    WHEN 'IS_ADMIN_FOR' THEN 'Admin'
    WHEN 'DOES_ARRIVALS_FOR' THEN 'ArrivalsAdmin'
    WHEN 'COUNTS_ARRIVALS_FOR' THEN 'ArrivalsCounter'
    WHEN 'IS_TELLER_FOR' THEN 'Teller'
    ELSE edgeType
  END,
  churchType: head([level IN ['Denomination', 'Oversight', 'Campus', 'Stream', 'Council', 'Governorship', 'Bacenta'] WHERE level IN labels(church)]),
  churchName: coalesce(church.name, '')
}) AS activeRoles
`

export const makeMemberInactive = `
MATCH (member:Member {id:$id})
WITH member, ['Active'] as labels
CALL apoc.create.removeLabels(member, labels)
YIELD node
WITH node
SET node:Inactive

WITH node
CREATE (log:HistoryLog)
SET log.id = apoc.create.uuid(),
log.timeStamp = datetime(),
log.historyRecord = $reason

WITH log, node
MATCH (node)-[:BELONGS_TO]->(church)
MATCH (admin:Member {id:$jwt.userId})
MERGE (today:TimeGraph {date: date()})
MERGE (admin)<-[:LOGGED_BY]-(log)
MERGE (node)-[:HAS_HISTORY]->(log)
MERGE (church)-[:HAS_HISTORY]->(log)
MERGE (log)-[:RECORDED_ON]->(today)

RETURN node as member
`

// Returns the member's properties as they were before the delete, so
// MakeMemberInactive can still answer its `Member` with the id and name of
// the member it removed.
export const removeDuplicateMember = `
MATCH (member:Member {id:$id})
WITH member, properties(member) AS snapshot
SET member:Inactive, member:DuplicateMember
REMOVE member:Active, member:Member

WITH member, snapshot
CREATE (log:HistoryLog)
SET log.id = apoc.create.uuid(),
log.timeStamp = datetime(),
log.historyRecord = $reason

WITH log, member, snapshot
MATCH (member)-[:BELONGS_TO]->(church)
MATCH (admin:Member {id:$jwt.userId})
MERGE (today:TimeGraph {date: date()})
MERGE (admin)<-[:LOGGED_BY]-(log)
MERGE (member)-[:HAS_HISTORY]->(log)
MERGE (church)-[:HAS_HISTORY]->(log)
MERGE (log)-[:RECORDED_ON]->(today)

WITH DISTINCT member, snapshot
DETACH DELETE member
RETURN snapshot AS member
`

// `Member.basonta` (= `(:Member)-[:BELONGS_TO]->(:Basonta)`) is modelled
// as 1:1 (SYN-147). Every write path in this repo that creates such a
// rel MUST first delete any pre-existing one from the same member, even
// when the path "knows" it shouldn't have one. The reference template is
// `UpdateMemberBasonta` in `api/src/schema/directory-crud.graphql` —
// `OPTIONAL MATCH (member)-[previous:BELONGS_TO]->(:Basonta) DELETE
// previous` BEFORE `MERGE (member)-[:BELONGS_TO]->(basonta)`. Neo4j 5
// has no native "single rel between two nodes" constraint, so this
// discipline at the write site is the guard.
//
// `createMember` below skips the explicit pre-delete because it CREATEs
// a brand-new `member` node in the same transaction — that node cannot
// hold any prior rels. Any future refactor that turns the CREATE into a
// MATCH/MERGE on a re-used Member id MUST add the OPTIONAL MATCH +
// DELETE pattern before the basonta MERGE.
export const createMember = `
MATCH (bacenta:Bacenta {id: $bacenta})
CREATE (member:Active:Member:IDL:Deer:User {whatsappNumber:$whatsappNumber})
      SET
      	member.id = apoc.create.uuid(),
      	member.firstName = $firstName,
      	member.middleName = $middleName,
      	member.lastName = $lastName,
      	member.email = CASE $email WHEN '' THEN null ELSE $email END,
      	member.phoneNumber = $phoneNumber,
        member.visitationArea = $visitationArea,
      	member.pictureUrl = $pictureUrl,
        member.registrationDate = datetime(),
        
        member.hasHolyGhostBaptism = false,
        member.hasWaterBaptism = false,
        member.graduatedUnderstandingSchools = [],
        member.hasAudioCollections = false,
        member.hasCampAttendance = false,
        member.hasBibleTranslations = false

      CREATE (log:HistoryLog:RegistrationLog)
        SET
        log.id =  apoc.create.uuid(),
        log.timeStamp = datetime(),
        log.historyRecord = $firstName +' ' +$lastName+' was registered on '+apoc.date.convertFormat(toString(date()), 'date', 'dd MMMM yyyy') + ' with ' + bacenta.name + ' Bacenta'

      WITH member, log
      MERGE (today:TimeGraph {date: date()})
      MERGE (date:TimeGraph {date: date($dob)})

      WITH member, log, today, date
      MATCH (currentUser:Member {id: $userId})
      MATCH (maritalStatus:MaritalStatus {status:$maritalStatus})
      MATCH (gender:Gender {gender: $gender})
      MATCH (bacenta:Bacenta {id: $bacenta})

      MERGE (log)-[:RECORDED_ON]->(today)
      MERGE (log)-[:LOGGED_BY]->(currentUser)
      MERGE (member)-[:HAS_HISTORY]->(log)
      MERGE (member)-[:HAS_MARITAL_STATUS]-> (maritalStatus)
      MERGE (member)-[:HAS_GENDER]-> (gender)
      MERGE (member)-[:WAS_BORN_ON]->(date)
      MERGE (member)-[:BELONGS_TO]->(bacenta)


      WITH member
         CALL {
         	WITH member
         	WITH member  WHERE $occupation IS NOT NULL
         	MERGE (occupation:Occupation {occupation:$occupation})
      	MERGE (member)-[:HAS_OCCUPATION]-> (occupation)
         	RETURN count(member) AS member_occupation
         	}

      WITH member
      CALL {
         	WITH member
         	WITH member  WHERE $basonta IS NOT NULL
         	MATCH (basonta:Basonta {id:$basonta})
      	MERGE (member)-[:BELONGS_TO]-> (basonta)
         	RETURN count(member) AS member_basonta
         	}

           MATCH (bacenta:Bacenta {id: $bacenta})
          MATCH (bacenta:Bacenta)<-[:HAS]-(governorship:Governorship)<-[:HAS]-(council:Council)
           RETURN member  {.id, .firstName,.middleName,.lastName,.email,.phoneNumber,.whatsappNumber,
            bacenta:bacenta{.id,governorship:governorship{.id}}}
      `

// SYN-147: Inactive members may carry a stale `:Basonta` BELONGS_TO rel
// from before they were made inactive. Without the OPTIONAL MATCH +
// DELETE below, the basonta CALL block further down (which MERGEs the
// new basonta) would produce a duplicate `(:Member)-[:BELONGS_TO]->
// (:Basonta)` for the reactivated member — the same root cause behind
// the 22 duplicates discovered on prod in 2026-05.
export const activateInactiveMember = `
MATCH (member:Inactive:Member {id: $id})
MATCH (bacenta:Bacenta {id: $bacenta})
MATCH (member)-[r1:BELONGS_TO]->(oldChurch) WHERE oldChurch:Bacenta OR oldChurch:ClosedBacenta
MATCH (member)-[r2:HAS_MARITAL_STATUS]-> (maritalStatus)
MATCH  (member)-[r3:WAS_BORN_ON]->(date)
// MUST stay in its own OPTIONAL MATCH clause: Cypher only enforces
// relationship-isomorphism within a single MATCH, so collapsing this into
// the r1 clause above would let the planner bind r1 == r4 and silently
// skip the Basonta cleanup. SYN-147.
OPTIONAL MATCH (member)-[r4:BELONGS_TO]->(:Basonta)
DELETE r1, r2, r3, r4

WITH member, bacenta
  SET
        member:IDL, member:Active, member:User,
        member.firstName = $firstName,
        member.middleName = $middleName,
        member.lastName = $lastName,
        member.phoneNumber = $phoneNumber,
        member.visitationArea = $visitationArea,
        member.pictureUrl = $pictureUrl

        REMOVE 
        member:Inactive

      CREATE (log:HistoryLog:RegistrationLog)
        SET
        log.id =  apoc.create.uuid(),
        log.timeStamp = datetime(),
        log.historyRecord = $firstName +' ' +$lastName+' was reregistered on '+apoc.date.convertFormat(toString(date()), 'date', 'dd MMMM yyyy') + ' with ' + bacenta.name + ' Bacenta'

      WITH member, log
      MERGE (today:TimeGraph {date: date()})
      MERGE (date:TimeGraph {date: date($dob)})

      WITH member, log, today, date
      MATCH (currentUser:Member {id:$userId})
      MATCH (maritalStatus:MaritalStatus {status:$maritalStatus})
      MATCH (bacenta:Bacenta {id: $bacenta})

      MERGE (log)-[:RECORDED_ON]->(today)
      MERGE (log)-[:LOGGED_BY]->(currentUser)
      MERGE (member)-[:HAS_HISTORY]->(log)
      MERGE (member)-[:HAS_MARITAL_STATUS]-> (maritalStatus)
      MERGE (member)-[:WAS_BORN_ON]->(date)
      MERGE (member)-[:BELONGS_TO]->(bacenta)


      WITH member
         CALL {
          WITH member
          WITH member  WHERE $occupation IS NOT NULL
          MERGE (occupation:Occupation {occupation:$occupation})
        MERGE (member)-[:HAS_OCCUPATION]-> (occupation)
          RETURN count(member) AS member_occupation
          }

      WITH member
      CALL {
          WITH member
          WITH member  WHERE $basonta IS NOT NULL
          MATCH (basonta:Basonta {id:$basonta})
          MERGE (member)-[:BELONGS_TO]-> (basonta)
          RETURN count(member) AS member_basonta
          }

           MATCH (bacenta:Bacenta {id: $bacenta})
          MATCH (bacenta:Bacenta)<-[:HAS]-(governorship:Governorship)<-[:HAS]-(council:Council)
           RETURN member  {.id, .firstName,.middleName,.lastName,.email,.phoneNumber,.whatsappNumber,
            bacenta:bacenta {.id,governorship:governorship{.id}}}
      `

export const checkInactiveMember = `
OPTIONAL MATCH (member:Inactive:Member)
WHERE member.email = $email
OR member.whatsappNumber = $whatsappNumber
RETURN count(member) AS count, member.id AS id
`

// Reactivate a deactivated member and move them to a given Bacenta, KEEPING
// their own details (unlike activateInactiveMember, which overwrites them from
// the create-member payload). Used when an email/whatsapp edit collides with a
// deactivated member: the admin reactivates them into the edited member's
// bacenta and then reconciles the records.
export const reactivateMemberToBacenta = `
MATCH (member:Inactive:Member {id: $id})
MATCH (bacenta:Bacenta {id: $bacentaId})
OPTIONAL MATCH (member)-[r1:BELONGS_TO]->(oldChurch)
  WHERE oldChurch:Bacenta OR oldChurch:ClosedBacenta
// Separate clause: relationship-isomorphism is only enforced within a single
// MATCH, so collapsing this into r1 above could bind r1 == r2 and silently skip
// the stale-Basonta cleanup. SYN-147.
OPTIONAL MATCH (member)-[r2:BELONGS_TO]->(:Basonta)
DELETE r1, r2

// DISTINCT collapses the row-per-stale-BELONGS_TO fan-out from the two
// OPTIONAL MATCH clauses, so the HistoryLog below is created exactly once.
WITH DISTINCT member, bacenta
SET member:Active, member:User, member:IDL
REMOVE member:Inactive

CREATE (log:HistoryLog:RegistrationLog)
  SET
  log.id = apoc.create.uuid(),
  log.timeStamp = datetime(),
  log.historyRecord = member.firstName + ' ' + member.lastName + ' was reactivated on ' + apoc.date.convertFormat(toString(date()), 'date', 'dd MMMM yyyy') + ' and moved to ' + bacenta.name + ' Bacenta'

WITH member, log, bacenta
MATCH (currentUser:Member {id: $userId})
MERGE (today:TimeGraph {date: date()})
MERGE (member)-[:BELONGS_TO]->(bacenta)
MERGE (member)-[:HAS_HISTORY]->(log)
MERGE (log)-[:RECORDED_ON]->(today)
MERGE (log)-[:LOGGED_BY]->(currentUser)

RETURN member {
  .id, .firstName, .middleName, .lastName, .email, .phoneNumber, .whatsappNumber,
  bacenta: bacenta { .id, .name }
} AS member
`

export const createBacenta = `
MATCH (lastCode:LastBankingCode)
CREATE (bacenta:Bacenta:Red:Active {name:$name, location: point({latitude:toFloat($venueLatitude), longitude:toFloat($venueLongitude), crs:'WGS-84'})})
  SET	bacenta.id = apoc.create.uuid(),
  bacenta.createdAt = datetime(),
  bacenta.sprinterTopUp = 0,
  bacenta.urvanTopUp = 0,
  bacenta.outbound = false,
  bacenta.bankingCode = lastCode.number,
  lastCode.number = bacenta.bankingCode

WITH bacenta
 MATCH (leader:Active:Member {id:$leaderId}) WHERE leader.email IS NOT NULL
 MATCH (governorship:Governorship {id:$governorshipId})
 MATCH (currentUser:Active:Member {id:$jwt.userId})
 MATCH (meetingDay:ServiceDay {day: $meetingDay})


CREATE (log:HistoryLog:ServiceLog)
SET log.id = apoc.create.uuid(),
 log.timeStamp = datetime(),
 log.historyRecord = bacenta.name +' Bacenta History Begins',
 log.priority = 7

 MERGE (governorship)-[:HAS]->(bacenta)
 MERGE (leader)-[:LEADS]->(bacenta)
 MERGE (bacenta)-[:MEETS_ON]->(meetingDay)

 MERGE (date:TimeGraph {date: date()})
 MERGE (log)-[:LOGGED_BY]->(currentUser)
 MERGE (log)-[:RECORDED_ON]->(date)
 MERGE (bacenta)-[:HAS_HISTORY]->(log)
 MERGE (bacenta)-[:CURRENT_HISTORY]->(log)
 MERGE (leader)-[:HAS_HISTORY]->(log)
 MERGE (leader)-[:CURRENT_HISTORY]->(log)


RETURN bacenta {.id, .name}, leader {.id, .firstName, .lastName, .email}, governorship {.id, .name}
`

export const createGovernorship = `
CREATE (governorship:Governorship {name: $name})
  SET	governorship.id = apoc.create.uuid(),
  governorship.createdAt = datetime()

WITH governorship
CREATE (log:HistoryLog:ServiceLog)
  SET
  log.id =  apoc.create.uuid(),
  log.timeStamp = datetime(),
  log.historyRecord = $name +' Governorship History Begins',
  log.priority = 6

WITH log, governorship
MATCH (leader:Active:Member {id: $leaderId}) WHERE leader.email IS NOT NULL
MATCH (currentUser:Active:Member {id:$jwt.userId})
MATCH (council:Council {id: $councilId})

MERGE (council)-[:HAS]->(governorship)
MERGE (leader)-[:LEADS]->(governorship)

MERGE (date:TimeGraph {date: date()})
MERGE (log)-[:LOGGED_BY]->(currentUser)
MERGE (log)-[:RECORDED_ON]->(date)
MERGE (governorship)-[:HAS_HISTORY]->(log)
MERGE (governorship)-[:CURRENT_HISTORY]->(log)
MERGE (leader)-[:HAS_HISTORY]->(log)
MERGE (leader)-[:CURRENT_HISTORY]->(log)

RETURN governorship {.id, .name}, leader {.id, .firstName, .lastName, .email}, council {.id, .name}
`

export const createCouncil = `
CREATE (council:Council {id:apoc.create.uuid(), name:$name})
  SET council.createdAt = datetime(),
    council.weekdayBalance  = 0.0,
    council.bussingSocietyBalance = 0.0,
    council.hrAmount = 0.0,
    council.bussingAmount = 0.0

WITH council
MATCH (leader:Active:Member {id: $leaderId}) WHERE leader.email IS NOT NULL
MATCH (currentUser:Active:Member {id:$jwt.userId})
MATCH (stream:Stream {id: $streamId})

CREATE (log:HistoryLog:ServiceLog)
  SET
  log.id =  apoc.create.uuid(),
  log.timeStamp = datetime(),
  log.historyRecord = $name +' Council History Begins',
  log.priority = 5

MERGE (stream)-[:HAS]->(council)
MERGE (leader)-[:LEADS]->(council)

MERGE (date:TimeGraph {date: date()})
MERGE (log)-[:LOGGED_BY]->(currentUser)
MERGE (log)-[:RECORDED_ON]->(date)
MERGE (council)-[:HAS_HISTORY]->(log)
MERGE (council)-[:CURRENT_HISTORY]->(log)
MERGE (leader)-[:HAS_HISTORY]->(log)
MERGE (leader)-[:CURRENT_HISTORY]->(log)

RETURN council {.id, .name}, leader {.id, .firstName, .lastName, .email}, stream {.id, .name}
`

export const createStream = `
CREATE (stream:Active:Stream {id:apoc.create.uuid(), name: $name})
  SET stream.bankAccount = $bankAccount,
    stream.createdAt = datetime()

WITH stream
CREATE (log:HistoryLog:ServiceLog)
  SET
  log.id =  apoc.create.uuid(),
  log.timeStamp = datetime(),
  log.historyRecord =  $name +' Stream History Begins',
  log.priority = 4

WITH log, stream
MATCH (leader:Active:Member {id: $leaderId}) WHERE leader.email IS NOT NULL
MATCH (currentUser:Active:Member {id:$jwt.userId})
MATCH (campus:Campus {id: $campusId})
MATCH (meetingDay:ServiceDay {day: $meetingDay})

WITH log,stream,leader,currentUser, campus, meetingDay
MERGE (campus)-[:HAS]->(stream)
MERGE (stream)-[:MEETS_ON]->(meetingDay)
MERGE (leader)-[:LEADS]->(stream)

MERGE (date:TimeGraph {date: date()})
MERGE (log)-[:LOGGED_BY]->(currentUser)
MERGE (log)-[:RECORDED_ON]->(date)
MERGE (stream)-[:HAS_HISTORY]->(log)
MERGE (stream)-[:CURRENT_HISTORY]->(log)
MERGE (leader)-[:HAS_HISTORY]->(log)
MERGE (leader)-[:CURRENT_HISTORY]->(log)

RETURN stream {.id, .name}, leader {.id, .firstName, .lastName, .email}, campus {.id, .name}
`

export const createCampus = `
CREATE (campus:Campus {id:apoc.create.uuid(), name:$name})
  SET campus.createdAt = datetime(),
  campus.noIncomeTracking = $noIncomeTracking,
  campus.currency = $currency,
  campus.conversionRateToDollar = $conversionRateToDollar

WITH campus
MATCH (leader:Active:Member {id: $leaderId}) WHERE leader.email IS NOT NULL
MATCH (currentUser:Active:Member {id:$jwt.userId})
MATCH (oversight:Oversight {id: $oversightId})

CREATE (log:HistoryLog:ServiceLog {priority: 3})
  SET
  log.id =  apoc.create.uuid(),
  log.timeStamp = datetime(),
  log.historyRecord =  $name +' Campus History Begins'

MERGE (oversight)-[:HAS]->(campus)
MERGE (leader)-[:LEADS]->(campus)

MERGE (date:TimeGraph {date: date()})
MERGE (log)-[:LOGGED_BY]->(currentUser)
MERGE (log)-[:RECORDED_ON]->(date)
MERGE (campus)-[:HAS_HISTORY]->(log)
MERGE (campus)-[:CURRENT_HISTORY]->(log)
MERGE (leader)-[:HAS_HISTORY]->(log)
MERGE (leader)-[:CURRENT_HISTORY]->(log)

RETURN campus {.id, .name, .noIncomeTracking, .currency, .conversionRateToDollar}, leader {.id, .firstName, .lastName, .email}, oversight {.id, .name}
`

export const createOversight = `
CREATE (oversight:Oversight {id:apoc.create.uuid(), name:$name})
  SET oversight.createdAt = datetime()

WITH oversight
MATCH (leader:Active:Member {id: $leaderId}) WHERE leader.email IS NOT NULL
MATCH (currentUser:Active:Member {id:$jwt.userId})
MATCH (denomination:Denomination {id: $denominationId})

CREATE (log:HistoryLog:ServiceLog)
  SET
  log.id =  apoc.create.uuid(),
  log.timeStamp = datetime(),
  log.historyRecord =  $name +' Oversight History Begins',
  log.priority = 2

MERGE (denomination)-[:HAS]->(oversight)
MERGE (leader)-[:LEADS]->(oversight)

MERGE (date:TimeGraph {date: date()})
MERGE (log)-[:LOGGED_BY]->(currentUser)
MERGE (log)-[:RECORDED_ON]->(date)
MERGE (oversight)-[:HAS_HISTORY]->(log)
MERGE (oversight)-[:CURRENT_HISTORY]->(log)
MERGE (leader)-[:HAS_HISTORY]->(log)
MERGE (leader)-[:CURRENT_HISTORY]->(log)

RETURN oversight {.id, .name}, leader {.id, .firstName, .lastName, .email}, denomination {.id, .name}
`
