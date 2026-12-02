/** Test fixtures shared by server and client tests. */
// Shaped after the documented realtimeStationArrival response (values made up).
export const sampleSubway = {
  errorMessage: { status: 200, code: 'INFO-000', message: '정상 처리되었습니다.', total: 3 },
  realtimeArrivalList: [
    { subwayId: '1002', updnLine: '내선', trainLineNm: '성수행 - 역삼방면', statnNm: '강남', bstatnNm: '성수', btrainNo: '2241', barvlDt: '120', arvlMsg2: '2분 후 (교대)', arvlCd: '99', recptnDt: '2026-12-02 15:30:00' },
    { subwayId: '1002', updnLine: '외선', trainLineNm: '신도림행 - 교대방면', statnNm: '강남', bstatnNm: '신도림', barvlDt: '0', arvlMsg2: '전역 도착', arvlCd: '5', recptnDt: '2026-12-02 15:30:05.0' },
    { subwayId: '1077', updnLine: '하행', trainLineNm: '광교행 - 양재방면', statnNm: '강남', bstatnNm: '광교', barvlDt: '300', arvlMsg2: '5분 후 (신논현)', arvlCd: '99', recptnDt: '2026-12-02 15:30:00' },
  ],
};

// Shaped after the official realtimePosition output fields (values made up).
export const samplePositions = {
  errorMessage: { status: 200, code: 'INFO-000', message: '정상 처리되었습니다.', total: 3 },
  realtimePositionList: [
    { subwayId: '1002', subwayNm: '2호선', statnId: '1002000222', statnNm: '강남', trainNo: '2241', lastRecptnDt: '20261202', recptnDt: '2026-12-02 15:31:00', updnLine: '0', statnTid: '1002000211', statnTnm: '성수', trainSttus: '2', directAt: '0', lstcarAt: '0' },
    { subwayId: '1002', subwayNm: '2호선', statnId: '1002000220', statnNm: '선릉', trainNo: '2239', recptnDt: '2026-12-02 15:31:00', updnLine: '0', statnTnm: '성수', trainSttus: '1', directAt: '0', lstcarAt: '0' },
    { subwayId: '1002', subwayNm: '2호선', statnNm: '', trainNo: '', recptnDt: '2026-12-02 15:31:00' },
  ],
};

// Shaped after the official getStationByUid response example (values partly made up).
export const sampleBus = {
  comMsgHeader: {},
  msgHeader: { headerCd: '0', headerMsg: '정상적으로 처리되었습니다.', itemCount: 0 },
  msgBody: {
    itemList: [
      { busRouteId: '100100391', busRouteAbrv: '2412', rtNm: '2412', adirection: '잠실역', nxtStn: '회현역', arrmsg1: '2분31초후[2번째 전]', arrmsg2: '12분후[9번째 전]', traTime1: '151', traTime2: '720', congestion1: '3', congestion2: '5', rerdieDiv1: '4', rerdieDiv2: '4', remndrNmpr1: '0', isFullFlag1: '0', isFullFlag2: '0', isLast1: '0', isLast2: '0', vehId1: '111049154', vehId2: '111049362' },
      { busRouteId: '100100058', busRouteAbrv: '341', rtNm: '341', adirection: '강동', nxtStn: '회현역', arrmsg1: '곧 도착', arrmsg2: '운행종료', traTime1: '0', traTime2: '0', congestion1: '4', congestion2: '0', vehId1: '111000001', vehId2: '' },
      { busRouteId: '204000046', busRouteAbrv: 'M4101', adirection: '수원', arrmsg1: '5분후[3번째 전]', traTime1: '300', rerdieDiv1: '1', remndrNmpr1: '12', congestion1: '0', vehId1: '2' },
    ],
  },
};
