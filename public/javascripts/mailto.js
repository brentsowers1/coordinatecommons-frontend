function mailTo() {  
  if (!document.getElementById("mailTo")) return false;
  var spanobj = document.getElementById("mailTo");
  var anch = document.createElement("a");
  var email = "brent" + "@coordinatecommons.com";
  var mailto = "mailto:" + email;
  anch.setAttribute("href",mailto);
  spanobj.appendChild(anch);
  var txt = document.createTextNode(email);
  anch.appendChild(txt);
  return true;
}

