// Times are seconds from the start of a move. Contacts fire once each.
export const giantCombat={
  hitStop:{intermediate:.028,final:.060},
  punchBufferAfter:.09,
  chainGrace:.66,
  hitProtection:.84,
  forwardRoll:{tapWindow:.28,invulnerableFrom:.24,invulnerableUntil:.57},
  energyThrow:{inputWindow:.32,cooldown:1.65,speed:840,damage:6},
  beam:{sustainedDamage:38.88,finalDamage:8,clashWinDamage:52},
  guard:{duration:.62}
};

export const hitReactions={
  body:{clip:"Hit To Body",duration:.66},
  headLeft:{clip:"Head Hit_left",duration:.76},
  headRight:{clip:"Head Hit_right",duration:.66}
};

export const FLY_KICK={
  id:"flyingKick",windupEnd:.53,landingAt:.98,recoveryEnd:1.20,reach:97,interruptCooldown:3.5,
  contacts:[{at:.77,damage:32,height:56}]
};

// Toe arcs were sampled from the source clips and are used as logic hit volumes.
export const GROUND_KICKS=[
  {id:"mmaKick1",windupEnd:.15,recoveryEnd:1.03,contacts:[{at:.49,damage:24}],
    arc:[[-.519,.875,.349],[-.351,.973,.457],[-.127,1.014,.537],[.117,.994,.526],[.318,.916,.430]]},
  {id:"roundhouse",windupEnd:.15,recoveryEnd:1.08,contacts:[{at:.48,damage:24}],
    arc:[[.342,.825,.452],[.170,.947,.582],[.011,.996,.634],[-.036,1.004,.616],[.007,.928,.643]]},
  {id:"mmaKick",windupEnd:.15,recoveryEnd:.91,contacts:[{at:.40,damage:24}],
    arc:[[.458,.844,.361],[.280,.985,.515],[.032,1.043,.582],[-.246,1.005,.575],[-.439,.900,.485]]}
];

export const STRIKES=[
  {id:"cross",windupEnd:.15,recoveryEnd:.56,reach:97,contacts:[{at:.26,damage:16,height:88}]},
  {id:"hook",windupEnd:.15,recoveryEnd:.60,reach:103,contacts:[{at:.28,damage:20,height:88}]}
];

export const strikeOf=swing=>swing.kick?FLY_KICK:swing.groundKick?GROUND_KICKS[swing.variant]:STRIKES[swing.index];
export const firstContact=move=>move.contacts[0].at;
export const lastContact=move=>move.contacts.at(-1).at;
