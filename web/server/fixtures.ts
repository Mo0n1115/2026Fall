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
