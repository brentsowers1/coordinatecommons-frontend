var fairfax;
function loadMap() {
  fairfax = new google.maps.LatLng(38.8525, -77.304167);
  var myOptions = {
    zoom: 5,
    center: fairfax,
    mapTypeId: google.maps.MapTypeId.ROADMAP,
    zoomControl: true,
    mapTypeControl: false,
    streetViewControl: false,
    rotateControl: false,
    fullscreenControl: false
  };
  var map = new google.maps.Map(document.getElementById("map_canvas"),
      myOptions);

  var marker = new google.maps.Marker({
    position: fairfax,
    map: map,
    title:"Coordinate Commons"
  });


  if(navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(function(position) {
      var geolocated = new google.maps.LatLng(position.coords.latitude,position.coords.longitude);
      var minLat = Math.min(fairfax.lat(), geolocated.lat());
      var minLng = Math.min(fairfax.lng(), geolocated.lng());
      var maxLat = Math.max(fairfax.lat(), geolocated.lat());
      var maxLng = Math.max(fairfax.lng(), geolocated.lng());
      var sw = new google.maps.LatLng(minLat, minLng);
      var ne = new google.maps.LatLng(maxLat, maxLng);
      var bounds = new google.maps.LatLngBounds(sw, ne);
      map.fitBounds(bounds);

      var my_marker = new google.maps.Marker({
        position: geolocated,
        map: map,
        title:"Your Location",
        icon: {
          url: "https://www.coordinatecommons.com/my_trips/images/mapicon-blue-dot.png",
          size: new google.maps.Size(32, 32),
          origin: new google.maps.Point(0,0),
          anchor: new google.maps.Point(16,32)
        }
      });
    }, function() {  });
  }


}
